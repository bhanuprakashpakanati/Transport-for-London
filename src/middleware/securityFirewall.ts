import type { Request, Response, NextFunction } from 'express';

interface RateBucket {
  timestamps: number[];
}

const rateBuckets = new Map<string, RateBucket>();

// Periodically prune stale buckets every 5 minutes to prevent memory growth
setInterval(() => {
  const cutoff = Date.now() - 120_000;
  for (const [key, bucket] of rateBuckets.entries()) {
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
    if (bucket.timestamps.length === 0) {
      rateBuckets.delete(key);
    }
  }
}, 300_000).unref();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function checkRateLimit(bucketKey: string, limit: number, windowMs: number): {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
} {
  const now = Date.now();
  const windowStart = now - windowMs;
  const bucket = rateBuckets.get(bucketKey) || { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > windowStart);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(bucketKey, bucket);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  bucket.timestamps.push(now);
  rateBuckets.set(bucketKey, bucket);
  return {
    allowed: true,
    remaining: Math.max(0, limit - bucket.timestamps.length),
    retryAfterSec: 0,
  };
}

const BLOCKED_BOT_USER_AGENTS =
  /(curl|wget|python-requests|python-urllib|aiohttp|scrapy|httrack|libwww-perl|go-http-client|java\/|okhttp|postmanruntime|insomnia|sqlmap|nikto|nmap|masscan|zgrab|gobuster|dirbuster)/i;

const PATH_AND_XSS_PROBE_REGEX =
  /(\.\.[/\\]|%2e%2e|%00|<script\b|javascript:|onerror\s*=|onload\s*=|xp_cmdshell|waitfor\s+delay|pg_sleep\s*\()/i;

const SQL_PROBE_REGEX =
  /(\bunion\s+(all\s+)?select\b|\bpg_catalog\b|\binformation_schema\b|\bpg_sleep\s*\(|;\s*(drop|delete|alter|truncate|insert|update|grant|revoke)\b)/i;

function extractAllowedHostnames(req: Request): Set<string> {
  const allowed = new Set<string>([
    'transportforlondon.ai.studio',
    'localhost',
    '127.0.0.1',
  ]);

  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].trim().toLowerCase();
  if (hostHeader) allowed.add(hostHeader);

  if (process.env.APP_URL) {
    try {
      allowed.add(new URL(process.env.APP_URL).hostname.toLowerCase());
    } catch {
      // ignore invalid APP_URL
    }
  }
  return allowed;
}

function isAllowedOriginHostname(hostname: string, allowedHosts: Set<string>): boolean {
  const h = hostname.toLowerCase();
  if (allowedHosts.has(h)) return true;
  if (h.endsWith('.run.app') || h.endsWith('.ai.studio')) return true;
  return false;
}

/**
 * Sets strict defensive HTTP security headers on every response while preserving
 * iframe preview compatibility for Google AI Studio.
 */
export function securityHeadersMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (req.path.startsWith('/api/')) {
    res.setHeader('X-Robots-Tag', 'noindex, noarchive, nosnippet');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
  } else {
    res.setHeader('X-Robots-Tag', 'noarchive');
  }

  next();
}

/**
 * Application-layer Web Application Firewall (WAF) & multi-tier rate limiter for /api/*:
 * - Blocks cross-origin scraping, CLI crawlers, path traversal, and injection payloads.
 * - Enforces sliding-window per-IP request limits.
 * - Keeps /api/health accessible for Cloud Run / uptime health probes.
 */
export function apiFirewallMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (!req.path.startsWith('/api/')) {
    next();
    return;
  }

  // Always allow uptime health checks
  if (req.path === '/api/health') {
    next();
    return;
  }

  // 1. Inspect URI and query string for traversal or injection probes
  const rawUrl = req.originalUrl || req.url || '';
  if (PATH_AND_XSS_PROBE_REGEX.test(rawUrl)) {
    res.status(403).json({ error: 'Request blocked by application security firewall.' });
    return;
  }

  // Check body for obvious attack signatures (allowing legitimate SELECT SQL on /api/db/query
  // where executeReadOnlySqlQuery runs strict read-only AST/regex enforcement, while blocking catalog/sleep probes)
  if (req.body && typeof req.body === 'object') {
    const serialized = JSON.stringify(req.body);
    if (serialized.length > 650_000) {
      res.status(413).json({ error: 'Payload exceeds security firewall limit.' });
      return;
    }
    if (PATH_AND_XSS_PROBE_REGEX.test(serialized) || SQL_PROBE_REGEX.test(serialized)) {
      res.status(403).json({ error: 'Suspicious payload blocked by security firewall.' });
      return;
    }
  }

  // 2. Block automated CLI scrapers / mirroring bots from scraping API feeds
  const userAgent = String(req.headers['user-agent'] || '');
  if (!userAgent || BLOCKED_BOT_USER_AGENTS.test(userAgent)) {
    res.status(403).json({
      error: 'Automated scraping and non-browser API harvesting are restricted by firewall policy.',
    });
    return;
  }

  // 3. Enforce same-origin / authorized host boundary when Origin or Referer is supplied
  const allowedHosts = extractAllowedHostnames(req);
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader !== 'null') {
    try {
      const originHost = new URL(originHeader).hostname;
      if (!isAllowedOriginHostname(originHost, allowedHosts)) {
        res.status(403).json({ error: 'Cross-origin API access blocked by firewall policy.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid Origin header.' });
      return;
    }
  }

  const refererHeader = req.headers.referer;
  if (typeof refererHeader === 'string' && refererHeader.length > 0) {
    try {
      const refererHost = new URL(refererHeader).hostname;
      if (!isAllowedOriginHostname(refererHost, allowedHosts)) {
        res.status(403).json({ error: 'Cross-site referer blocked by firewall policy.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid Referer header.' });
      return;
    }
  }

  // 4. Sliding-window rate limiting per client IP & sensitivity tier
  const clientIp = getClientIp(req);
  const isMutationRoute =
    req.path.startsWith('/api/db/sync') ||
    req.path.startsWith('/api/db/evals') ||
    req.path.startsWith('/api/db/causes');
  const isHeavyRoute =
    req.path === '/api/chat' ||
    req.path === '/api/db/query' ||
    req.path === '/api/analytics/hub' ||
    req.path.startsWith('/api/export/');

  const tier = isMutationRoute ? 'mutation' : isHeavyRoute ? 'heavy' : 'standard';
  const limit = isMutationRoute ? 12 : isHeavyRoute ? 24 : 90;
  const windowMs = 60_000;

  const rate = checkRateLimit(`${tier}:${clientIp}`, limit, windowMs);
  res.setHeader('X-RateLimit-Remaining', String(rate.remaining));

  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    res.status(429).json({
      error: 'Rate limit exceeded. Please wait briefly before making more requests.',
    });
    return;
  }

  next();
}
