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
  /(curl|wget|python-requests|python-urllib|aiohttp|scrapy|httrack|libwww-perl|go-http-client|java\/|okhttp|postmanruntime|insomnia|sqlmap|nikto|nmap|masscan|zgrab|gobuster|dirbuster|headlesschrome|puppeteer|playwright|phantomjs|selenium|httpie|axios\/|node-fetch|undici)/i;

const PATH_AND_XSS_PROBE_REGEX =
  /(\.\.[/\\]|%2e%2e|%00|<script\b|javascript:|onerror\s*=|onload\s*=|xp_cmdshell|waitfor\s+delay|pg_sleep\s*\()/i;

const SQL_PROBE_REGEX =
  /(\bunion\s+(all\s+)?select\b|\bpg_catalog\b|\binformation_schema\b|\bpg_sleep\s*\(|;\s*(drop|delete|alter|truncate|insert|update|grant|revoke)\b)/i;

function hasPrototypePollutionKey(obj: unknown, depth = 0): boolean {
  if (depth > 8 || !obj || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => hasPrototypePollutionKey(item, depth + 1));
  }
  for (const key of Object.keys(obj)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (hasPrototypePollutionKey((obj as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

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
  res.setHeader('X-Download-Options', 'noopen');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Origin-Agent-Cluster', '?1');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

  const frameAncestors =
    "frame-ancestors 'self' https://*.ai.studio https://*.run.app https://aistudio.google.com https://*.google.com";
  if (process.env.NODE_ENV === 'production') {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://apis.google.com https://*.firebaseapp.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https://tiles.openfreemap.org https://*.googleusercontent.com",
        "connect-src 'self' https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://*.googleapis.com https://tiles.openfreemap.org",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        frameAncestors,
      ].join('; ')
    );
  } else {
    res.setHeader(
      'Content-Security-Policy',
      `object-src 'none'; base-uri 'self'; form-action 'self'; ${frameAncestors}`
    );
  }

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
    if (hasPrototypePollutionKey(req.body)) {
      res.status(403).json({ error: 'Unsafe JSON key blocked by security firewall.' });
      return;
    }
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

  // 3. Enforce same-origin / authorized host boundary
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

  // Enforce allowed HTTP methods and JSON content-type on state-changing / AI POST calls
  const method = req.method.toUpperCase();
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    res.status(405).json({ error: 'Method not allowed by security firewall.' });
    return;
  }

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const hasAuthBearer = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');
    if (!originHeader && !refererHeader && !hasAuthBearer) {
      res.status(403).json({ error: 'Direct unoriginated write/query requests are blocked by firewall policy.' });
      return;
    }
    const contentLen = Number(req.headers['content-length'] || 0);
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (contentLen > 0 && !contentType.includes('application/json')) {
      res.status(415).json({ error: 'Only application/json payloads are permitted by security policy.' });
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
    req.path === '/api/tfl/archive' ||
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
