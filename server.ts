import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import type { Content } from '@google/genai';
import {
  getStatusSeverity,
  normalizeDisruptionRows,
  normalizeLineName,
  normalizeLiveLineItems,
  normalizeStatusRows,
  STANDARD_LINES,
  type ProjectDataset,
  type ServerDisruptionItem,
  type ServerLineStatusItem,
  type ServerStationItem,
  type ServerStatusSnapshot,
} from './tflServerAnalytics.ts';
import { deriveStationsFromLines } from './src/data/tflStations.ts';
import { requireAuth, requireOwner, type AuthRequest } from './src/middleware/auth.ts';
import {
  apiFirewallMiddleware,
  securityHeadersMiddleware,
} from './src/middleware/securityFirewall.ts';
import { warmUpDatabase } from './src/db/index.ts';
import { getOrCreateUser } from './src/db/users.ts';
import {
  buildWideCsvFromSnapshots,
  getLatestEvalRunFromDb,
  getWarehouseRollupsFromDb,
  verifyCauseLabelInDb,
} from './src/db/warehouse.ts';
import { tflCollector } from './src/services/tflCollector.ts';
import { computeDataQualityReport } from './src/services/tflDataQuality.ts';
import {
  buildCauseAnalyticsReport,
  CAUSE_CATEGORIES,
  classifyNewReasonsWithGemini,
} from './src/services/tflCauseClassifier.ts';
import { computeLeadInsightReport } from './src/services/tflAnalyticsModels.ts';
import { buildForecastReport } from './src/services/tflForecastModel.ts';
import { runSignalBoxEvalBenchmark, type EvalBenchmarkReport } from './src/services/tflEvalSuite.ts';
import {
  buildSystemInstruction,
  getAiClient,
  runGroundedChatWithTools,
} from './src/services/tflSignalBoxRunner.ts';
import {
  ensureArrangedSqlDatasets,
  executeReadOnlySqlQuery,
  getArrangedDatasetCatalog,
  syncLiveAndAnalyticsTablesToDb,
} from './src/services/tflSqlWorkbench.ts';
import {
  LONDON_ZONES_META,
  classifyWmoWeatherCode,
  computeAstronomicalLondonSunMinutes,
  getLondonClockParts,
  type LondonWeatherPayload,
  type LondonZoneId,
  type ZoneWeatherSnapshot,
} from './src/utils/londonAtmosphere.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EVAL_RESULTS_FILE = path.join(__dirname, 'eval_results.json');

const PORT = Number(process.env.PORT) || 3000;
const LIVE_STATUS_URL =
  process.env.TUBE_FEED_URL ||
  'https://script.google.com/macros/s/AKfycbwJsdPXbMRdK-dihdzvGKDIbJQ4CSQok-ocsv9MqSL5qnc6Qm-GCu_bo2MpMpl7eUJZ/exec';
const HISTORY_7_URL = `${LIVE_STATUS_URL}?history=7`;
const STATUS_SHEET_URL = `${LIVE_STATUS_URL}?status=3650`;
const DISRUPTIONS_SHEET_URL = `${LIVE_STATUS_URL}?disruptions=3650`;
const MAP_FEED_URL = `${LIVE_STATUS_URL}?map=1`;

interface ChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
}

interface ChatRequestBody {
  messages: ChatMessageInput[];
  context?: {
    lines?: unknown[];
    stations?: unknown[];
    extraSnapshots?: unknown[];
    extraDisruptions?: unknown[];
    activeTab?: string;
    lastUpdated?: string | null;
  };
}

const CACHE_TTL_MS = 20_000;

let cachedLines: ServerLineStatusItem[] = [];
let cachedLinesFetchedAt = 0;

let cachedStatusSnapshots: ServerStatusSnapshot[] = [];
let cachedStatusFetchedAt = 0;

let cachedDisruptions: ServerDisruptionItem[] = [];
let cachedDisruptionsFetchedAt = 0;

let cachedMapStations: ServerStationItem[] = [];
let cachedMapFetchedAt = 0;

let cachedRawHistory7: unknown[] = [];
let cachedRawHistory7At = 0;

let cachedRawStatusSheet: unknown[] = [];
let cachedRawStatusSheetAt = 0;

let cachedRawDisruptionsSheet: unknown[] = [];
let cachedRawDisruptionsSheetAt = 0;

const WEATHER_CACHE_TTL_MS = 180_000;
let cachedLondonWeather: LondonWeatherPayload | null = null;
let cachedLondonWeatherAt = 0;
let cachedLondonWeatherDate = '';

async function fetchJsonWithTimeout(url: string, timeoutMs = 9000): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchLiveLinesFromTflFeed(): Promise<ServerLineStatusItem[]> {
  const now = Date.now();
  if (cachedLines.length > 0 && now - cachedLinesFetchedAt < CACHE_TTL_MS) {
    return cachedLines;
  }
  try {
    const data = await fetchJsonWithTimeout(LIVE_STATUS_URL, 7000);
    if (Array.isArray(data) && data.length > 0) {
      cachedLines = normalizeLiveLineItems(data);
      cachedLinesFetchedAt = Date.now();
    }
  } catch (err) {
    console.warn('Server live feed refresh warning:', err instanceof Error ? err.message : err);
  }
  return cachedLines;
}

export async function fetchRawHistory7FromTflFeed(): Promise<unknown[]> {
  const now = Date.now();
  if (cachedRawHistory7.length > 0 && now - cachedRawHistory7At < CACHE_TTL_MS) {
    return cachedRawHistory7;
  }
  try {
    const data = await fetchJsonWithTimeout(HISTORY_7_URL, 9000);
    if (Array.isArray(data) && data.length > 0) {
      cachedRawHistory7 = data;
      cachedRawHistory7At = Date.now();
    }
  } catch (err) {
    console.warn('Server History-7 refresh warning:', err instanceof Error ? err.message : err);
  }
  return cachedRawHistory7;
}

export async function fetchStatusSheetFromTflFeed(): Promise<ServerStatusSnapshot[]> {
  const now = Date.now();
  if (cachedStatusSnapshots.length > 0 && now - cachedStatusFetchedAt < CACHE_TTL_MS) {
    return cachedStatusSnapshots;
  }
  try {
    const data = await fetchJsonWithTimeout(STATUS_SHEET_URL, 10000);
    if (Array.isArray(data) && data.length > 0) {
      cachedRawStatusSheet = data;
      cachedRawStatusSheetAt = Date.now();
      const normalized = normalizeStatusRows(data);
      if (normalized.length > 0) {
        cachedStatusSnapshots = normalized;
        cachedStatusFetchedAt = Date.now();
      }
    }
  } catch (err) {
    console.warn('Server Status sheet refresh warning:', err instanceof Error ? err.message : err);
  }
  return cachedStatusSnapshots;
}

export async function fetchRawStatusSheetArchive(): Promise<unknown[]> {
  const now = Date.now();
  if (cachedRawStatusSheet.length > 0 && now - cachedRawStatusSheetAt < CACHE_TTL_MS) {
    return cachedRawStatusSheet;
  }
  await fetchStatusSheetFromTflFeed();
  return cachedRawStatusSheet;
}

export async function fetchDisruptionsSheetFromTflFeed(): Promise<ServerDisruptionItem[]> {
  const now = Date.now();
  if (cachedDisruptions.length > 0 && now - cachedDisruptionsFetchedAt < CACHE_TTL_MS) {
    return cachedDisruptions;
  }
  try {
    const data = await fetchJsonWithTimeout(DISRUPTIONS_SHEET_URL, 9000);
    if (Array.isArray(data) && data.length > 0) {
      cachedRawDisruptionsSheet = data;
      cachedRawDisruptionsSheetAt = Date.now();
      const normalized = normalizeDisruptionRows(data);
      if (normalized.length > 0) {
        cachedDisruptions = normalized;
        cachedDisruptionsFetchedAt = Date.now();
      }
    }
  } catch (err) {
    console.warn('Server Disruptions sheet refresh warning:', err instanceof Error ? err.message : err);
  }
  return cachedDisruptions;
}

export async function fetchRawDisruptionsArchive(): Promise<unknown[]> {
  const now = Date.now();
  if (cachedRawDisruptionsSheet.length > 0 && now - cachedRawDisruptionsSheetAt < CACHE_TTL_MS) {
    return cachedRawDisruptionsSheet;
  }
  await fetchDisruptionsSheetFromTflFeed();
  return cachedRawDisruptionsSheet;
}

export async function fetchMapStationsFromTflFeed(
  fallbackLines: ServerLineStatusItem[] = []
): Promise<ServerStationItem[]> {
  const now = Date.now();
  if (cachedMapStations.length > 0 && now - cachedMapFetchedAt < CACHE_TTL_MS) {
    return cachedMapStations;
  }
  try {
    const data = await fetchJsonWithTimeout(MAP_FEED_URL, 6000);
    if (data && typeof data === 'object' && Array.isArray((data as { stations?: unknown[] }).stations)) {
      const rawStations = (data as { stations: unknown[] }).stations;
      cachedMapStations = rawStations
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s) => ({
          name: String(s.name || ''),
          lat: typeof s.lat === 'number' ? s.lat : undefined,
          lon: typeof s.lon === 'number' ? s.lon : undefined,
          lines: Array.isArray(s.lines) ? s.lines.map((l) => normalizeLineName(String(l))) : [],
          status: String(s.status || 'Unknown'),
          severity: s.severity as number | string | undefined,
          reason: String(s.reason || ''),
        }))
        .filter((s) => s.name.length > 0);
      cachedMapFetchedAt = Date.now();
    }
  } catch {
    // Fallback below derives full canonical station topology from live line status
  }

  if (cachedMapStations.length === 0) {
    const derived = deriveStationsFromLines(
      fallbackLines.map((l) => ({
        line: l.line,
        status: l.status,
        severity: l.severity,
        reason: l.reason,
        updated: l.updated,
      }))
    );
    return derived.map((st) => ({
      name: st.name,
      lat: st.lat,
      lon: st.lon,
      lines: (st.lines || []).map((l) => normalizeLineName(l)),
      status: st.status,
      severity: st.severity,
      reason: st.reason,
    }));
  }
  return cachedMapStations;
}

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function formatFallbackLocalSunIso(dateStr: string, minutesFromMidnight: number): string {
  const clamped = ((Math.round(minutesFromMidnight) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${dateStr}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function buildAstronomicalWeatherFallback(nowDate: Date = new Date()): LondonWeatherPayload {
  const clock = getLondonClockParts(nowDate);
  const sun = computeAstronomicalLondonSunMinutes(nowDate, clock.tzLabel);
  const sunriseLocal = formatFallbackLocalSunIso(clock.dateStr, sun.sunriseMin);
  const sunsetLocal = formatFallbackLocalSunIso(clock.dateStr, sun.sunsetMin);
  const isDay =
    clock.minutesSinceMidnight >= sun.sunriseMin &&
    clock.minutesSinceMidnight <= sun.sunsetMin;

  const zones = {} as Record<LondonZoneId, ZoneWeatherSnapshot>;
  for (const meta of LONDON_ZONES_META) {
    zones[meta.zoneId] = {
      zoneId: meta.zoneId,
      zoneLabel: meta.zoneLabel,
      latitude: meta.latitude,
      longitude: meta.longitude,
      temperatureC: 11,
      apparentTemperatureC: 10,
      weatherCode: 1,
      condition: 'partly-cloudy',
      conditionLabel: isDay ? 'Partly Cloudy' : 'Clear Night',
      cloudCoverPct: 35,
      precipitationMm: 0,
      rainMm: 0,
      snowfallCm: 0,
      windSpeedKmh: 12,
      isDay,
      sunriseLocal,
      sunsetLocal,
    };
  }

  return {
    fetchedAt: nowDate.toISOString(),
    londonTimeIso: `${clock.dateStr}T${clock.timeLabel}`,
    source: 'astronomical-fallback',
    zones,
  };
}

export async function fetchLondonWeatherPayload(): Promise<LondonWeatherPayload> {
  const now = Date.now();
  const nowDate = new Date();
  const clock = getLondonClockParts(nowDate);

  if (
    cachedLondonWeather &&
    cachedLondonWeatherDate === clock.dateStr &&
    now - cachedLondonWeatherAt < WEATHER_CACHE_TTL_MS
  ) {
    return cachedLondonWeather;
  }

  const fallbackSun = computeAstronomicalLondonSunMinutes(nowDate, clock.tzLabel);
  const defaultSunrise = formatFallbackLocalSunIso(clock.dateStr, fallbackSun.sunriseMin);
  const defaultSunset = formatFallbackLocalSunIso(clock.dateStr, fallbackSun.sunsetMin);

  try {
    const lats = LONDON_ZONES_META.map((z) => z.latitude).join(',');
    const lons = LONDON_ZONES_META.map((z) => z.longitude).join(',');
    const weatherUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
      `&current=temperature_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,wind_speed_10m` +
      `&daily=sunrise,sunset&timezone=Europe%2FLondon&forecast_days=1`;

    const raw = await fetchJsonWithTimeout(weatherUrl, 6000);
    const entries = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];

    if (entries.length >= LONDON_ZONES_META.length) {
      const zones = {} as Record<LondonZoneId, ZoneWeatherSnapshot>;

      LONDON_ZONES_META.forEach((meta, idx) => {
        const entry = (entries[idx] || {}) as {
          current?: Record<string, unknown>;
          daily?: { sunrise?: unknown[]; sunset?: unknown[] };
        };
        const cur = entry.current || {};
        const tempC = clampFinite(cur.temperature_2m, -30, 50, 11);
        const appTempC = clampFinite(cur.apparent_temperature, -35, 55, tempC);
        const weatherCode = Math.round(clampFinite(cur.weather_code, 0, 99, 0));
        const cloudCoverPct = Math.round(clampFinite(cur.cloud_cover, 0, 100, 25));
        const rainMm = clampFinite(cur.rain, 0, 200, 0) + clampFinite(cur.showers, 0, 200, 0);
        const precipitationMm = clampFinite(cur.precipitation, 0, 200, rainMm);
        const snowfallCm = clampFinite(cur.snowfall, 0, 100, 0);
        const windSpeedKmh = clampFinite(cur.wind_speed_10m, 0, 200, 10);
        const isDay = Number(cur.is_day) === 1;

        const sunriseRaw = Array.isArray(entry.daily?.sunrise)
          ? String(entry.daily?.sunrise[0] || '')
          : '';
        const sunsetRaw = Array.isArray(entry.daily?.sunset)
          ? String(entry.daily?.sunset[0] || '')
          : '';

        const sunriseLocal = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(sunriseRaw)
          ? sunriseRaw.slice(0, 16)
          : defaultSunrise;
        const sunsetLocal = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(sunsetRaw)
          ? sunsetRaw.slice(0, 16)
          : defaultSunset;

        const classified = classifyWmoWeatherCode(weatherCode, cloudCoverPct, precipitationMm);

        zones[meta.zoneId] = {
          zoneId: meta.zoneId,
          zoneLabel: meta.zoneLabel,
          latitude: meta.latitude,
          longitude: meta.longitude,
          temperatureC: Math.round(tempC * 10) / 10,
          apparentTemperatureC: Math.round(appTempC * 10) / 10,
          weatherCode,
          condition: classified.condition,
          conditionLabel: classified.label,
          cloudCoverPct,
          precipitationMm: Math.round(precipitationMm * 100) / 100,
          rainMm: Math.round(rainMm * 100) / 100,
          snowfallCm: Math.round(snowfallCm * 100) / 100,
          windSpeedKmh: Math.round(windSpeedKmh * 10) / 10,
          isDay,
          sunriseLocal,
          sunsetLocal,
        };
      });

      cachedLondonWeather = {
        fetchedAt: nowDate.toISOString(),
        londonTimeIso: `${clock.dateStr}T${clock.timeLabel}`,
        source: 'open-meteo',
        zones,
      };
      cachedLondonWeatherAt = now;
      cachedLondonWeatherDate = clock.dateStr;
      return cachedLondonWeather;
    }
  } catch (err) {
    console.warn('London weather refresh warning:', err instanceof Error ? err.message : 'unavailable');
  }

  if (cachedLondonWeather && cachedLondonWeatherDate === clock.dateStr) {
    return cachedLondonWeather;
  }
  return buildAstronomicalWeatherFallback(nowDate);
}

function normalizeStationsInput(raw: unknown[]): ServerStationItem[] {
  return raw
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s) => ({
      name: String(s.name || ''),
      lat: typeof s.lat === 'number' ? s.lat : undefined,
      lon: typeof s.lon === 'number' ? s.lon : undefined,
      lines: Array.isArray(s.lines) ? s.lines.map((l) => normalizeLineName(String(l))) : [],
      status: String(s.status || 'Unknown'),
      severity: s.severity as number | string | undefined,
      reason: String(s.reason || ''),
    }))
    .filter((s) => s.name.length > 0);
}

function mergeSnapshots(
  base: ServerStatusSnapshot[],
  extra: ServerStatusSnapshot[]
): ServerStatusSnapshot[] {
  if (extra.length === 0) return base;
  const map = new Map<string, ServerStatusSnapshot>();
  base.forEach((s) => map.set(`${s.snapshotId}_${s.timestampMs}`, s));
  extra.forEach((s) => map.set(`${s.snapshotId}_${s.timestampMs}`, s));
  return Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
}

function mergeDisruptions(
  base: ServerDisruptionItem[],
  extra: ServerDisruptionItem[]
): ServerDisruptionItem[] {
  if (extra.length === 0) return base;
  const map = new Map<string, ServerDisruptionItem>();
  base.forEach((d) => map.set(`${d.snapshotId}-${d.line}-${d.event}-${d.timestampMs}`, d));
  extra.forEach((d) => map.set(`${d.snapshotId}-${d.line}-${d.event}-${d.timestampMs}`, d));
  return Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
}

function computeInMemoryRollupFallback(snapshots: ServerStatusSnapshot[]) {
  const dailyMap = new Map<
    string,
    { dateLondon: string; lineName: string; totalChecks: number; goodChecks: number; disruptedChecks: number }
  >();
  const weeklyMap = new Map<
    string,
    { isoWeek: string; lineName: string; totalChecks: number; goodChecks: number; disruptedChecks: number }
  >();
  const hourlyMap = new Map<
    string,
    {
      dateLondon: string;
      hourLondon: number;
      lineName: string;
      totalChecks: number;
      goodChecks: number;
      disruptedChecks: number;
    }
  >();

  for (const s of snapshots) {
    for (const [lineName, status] of Object.entries(s.statuses)) {
      if (!STANDARD_LINES.includes(lineName)) continue;
      const isGood = getStatusSeverity(status) === 'good';

      const dKey = `${s.dateLondon}|${lineName}`;
      const d = dailyMap.get(dKey) || {
        dateLondon: s.dateLondon,
        lineName,
        totalChecks: 0,
        goodChecks: 0,
        disruptedChecks: 0,
      };
      d.totalChecks++;
      if (isGood) d.goodChecks++;
      else d.disruptedChecks++;
      dailyMap.set(dKey, d);

      const wKey = `${s.isoWeek}|${lineName}`;
      const w = weeklyMap.get(wKey) || {
        isoWeek: s.isoWeek,
        lineName,
        totalChecks: 0,
        goodChecks: 0,
        disruptedChecks: 0,
      };
      w.totalChecks++;
      if (isGood) w.goodChecks++;
      else w.disruptedChecks++;
      weeklyMap.set(wKey, w);

      const hKey = `${s.dateLondon}|${s.hourLondon}|${lineName}`;
      const h = hourlyMap.get(hKey) || {
        dateLondon: s.dateLondon,
        hourLondon: s.hourLondon,
        lineName,
        totalChecks: 0,
        goodChecks: 0,
        disruptedChecks: 0,
      };
      h.totalChecks++;
      if (isGood) h.goodChecks++;
      else h.disruptedChecks++;
      hourlyMap.set(hKey, h);
    }
  }

  const addPct = <T extends { totalChecks: number; goodChecks: number }>(r: T) => ({
    ...r,
    goodPct: r.totalChecks > 0 ? Math.round((r.goodChecks / r.totalChecks) * 1000) / 10 : 100,
  });

  return {
    daily: Array.from(dailyMap.values())
      .map(addPct)
      .sort((a, b) => b.dateLondon.localeCompare(a.dateLondon) || a.lineName.localeCompare(b.lineName)),
    weekly: Array.from(weeklyMap.values())
      .map(addPct)
      .sort((a, b) => b.isoWeek.localeCompare(a.isoWeek) || a.lineName.localeCompare(b.lineName)),
    hourly: Array.from(hourlyMap.values())
      .map(addPct)
      .sort((a, b) => b.dateLondon.localeCompare(a.dateLondon) || a.hourLondon - b.hourLondon)
      .slice(0, 400),
  };
}

function readLocalEvalFile(): EvalBenchmarkReport | null {
  try {
    if (fs.existsSync(EVAL_RESULTS_FILE)) {
      const raw = fs.readFileSync(EVAL_RESULTS_FILE, 'utf-8');
      return JSON.parse(raw) as EvalBenchmarkReport;
    }
  } catch {
    // ignore
  }
  return null;
}

async function buildFullDataset(): Promise<ProjectDataset> {
  const [liveLines, snapshots, disruptions] = await Promise.all([
    fetchLiveLinesFromTflFeed(),
    fetchStatusSheetFromTflFeed(),
    fetchDisruptionsSheetFromTflFeed(),
  ]);
  const stations = await fetchMapStationsFromTflFeed(liveLines);

  return {
    liveLines,
    stations,
    snapshots,
    disruptions,
    dataTimestamp: liveLines[0]?.updated || new Date().toISOString(),
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '512kb' }));
  app.use(apiFirewallMiddleware);

  // Basic health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  // Firewall-protected same-origin TfL telemetry proxies (keeps upstream Google Sheet URL strictly server-side)
  app.get('/api/tfl/live', async (_req, res) => {
    try {
      const liveLines = await fetchLiveLinesFromTflFeed();
      res.json(liveLines);
    } catch {
      res.status(502).json({ error: 'Unable to reach TfL telemetry feed.' });
    }
  });

  app.get('/api/tfl/stations', async (_req, res) => {
    try {
      const liveLines = await fetchLiveLinesFromTflFeed();
      const stations = await fetchMapStationsFromTflFeed(liveLines);
      res.json({
        updated: liveLines[0]?.updated || new Date().toISOString(),
        stations,
      });
    } catch {
      res.status(502).json({ error: 'Unable to load station telemetry.' });
    }
  });

  app.get('/api/tfl/history', async (_req, res) => {
    try {
      const historyRows = await fetchRawHistory7FromTflFeed();
      res.json(historyRows);
    } catch {
      res.status(502).json({ error: 'Unable to load 7-day history telemetry.' });
    }
  });

  app.get('/api/tfl/archive', async (req, res) => {
    try {
      const kind = String(req.query.type || 'status').toLowerCase();
      if (kind === 'disruptions') {
        const rows = await fetchRawDisruptionsArchive();
        res.json(rows);
        return;
      }
      if (kind === 'status') {
        const rows = await fetchRawStatusSheetArchive();
        res.json(rows);
        return;
      }
      res.status(400).json({ error: 'Invalid archive type requested.' });
    } catch {
      res.status(502).json({ error: 'Unable to load archive telemetry.' });
    }
  });

  app.get('/api/tfl/weather', async (_req, res) => {
    try {
      const payload = await fetchLondonWeatherPayload();
      res.json(payload);
    } catch {
      res.status(502).json({ error: 'Unable to load London weather telemetry.' });
    }
  });

  // Public Data Engineering & Analytics Hub summary (Aggregated open TfL telemetry; zero DB secrets exposed)
  app.get('/api/analytics/hub', async (_req, res) => {
    try {
      const dataset = await buildFullDataset();

      // Fetch SQL warehouse rollups cleanly if seeded, with graceful aggregate fallback
      let warehouseTotals = {
        totalLineRows: dataset.snapshots.reduce((s, r) => s + Object.keys(r.statuses).length, 0),
        distinctSnapshots: dataset.snapshots.length,
        totalDisruptionEvents: dataset.disruptions.length,
        minDate: dataset.snapshots[0]?.dateLondon || null,
        maxDate: dataset.snapshots[dataset.snapshots.length - 1]?.dateLondon || null,
        newestTimestampUtc: dataset.snapshots[dataset.snapshots.length - 1]?.timestampUtc || null,
      };
      let rollups = computeInMemoryRollupFallback(dataset.snapshots);
      let recentRuns = tflCollector.recentRuns;

      try {
        const dbRollups = await getWarehouseRollupsFromDb();
        if (dbRollups.totals.distinctSnapshots > 0) {
          warehouseTotals = dbRollups.totals;
          rollups = {
            daily: dbRollups.daily,
            weekly: dbRollups.weekly,
            hourly: dbRollups.hourly,
          };
        }
        if (dbRollups.recentIngestionRuns.length > 0) {
          recentRuns = dbRollups.recentIngestionRuns.map((r) => ({
            ...r,
            status: r.status === 'error' ? 'error' : 'ok',
          }));
        }
      } catch {
        // Fallback already computed above; keep UI resilient
      }

      const failRunsCount = recentRuns.filter((r) => r.status === 'error').length;
      const okRunsCount = recentRuns.filter((r) => r.status === 'ok').length;
      const dataQuality = computeDataQualityReport(dataset.snapshots, {
        lastSuccessfulPullUtc:
          tflCollector.lastSuccessfulPullUtc ||
          recentRuns.find((r) => r.status === 'ok')?.finishedAt ||
          null,
        pollSuccessCount: Math.max(tflCollector.pollSuccessCount, okRunsCount),
        pollFailureCount: Math.max(tflCollector.pollFailureCount, failRunsCount),
        recentRuns,
      });

      const leadInsight = computeLeadInsightReport(dataset.snapshots, dataset.disruptions);
      const causes = await buildCauseAnalyticsReport(dataset.disruptions, dataset.liveLines);
      const forecast = buildForecastReport(dataset.snapshots);

      let latestEval: EvalBenchmarkReport | null = null;
      try {
        const dbEval = await getLatestEvalRunFromDb();
        if (dbEval?.resultsJson) {
          latestEval = dbEval.resultsJson as EvalBenchmarkReport;
        }
      } catch {
        // Fallback to local eval file
      }
      if (!latestEval) {
        latestEval = readLocalEvalFile();
      }

      void syncLiveAndAnalyticsTablesToDb(dataset, forecast, latestEval).catch(() => {});

      res.json({
        generatedAt: new Date().toISOString(),
        warehouse: {
          totals: warehouseTotals,
          daily: rollups.daily.slice(0, 120),
          weekly: rollups.weekly.slice(0, 60),
          hourly: rollups.hourly.slice(0, 160),
        },
        dataQuality,
        leadInsight,
        causes,
        forecast,
        latestEval,
      });
    } catch (err) {
      console.error('Analytics hub error:', err);
      res.status(500).json({ error: 'Unable to compute analytics hub telemetry.' });
    }
  });

  // Area 1: Protected CSV bulk archive export (Owner Google Sign-In required)
  app.get('/api/export/sheets.csv', requireAuth, requireOwner, async (req: AuthRequest, res) => {
    try {
      const mode = String(req.query.mode || 'snapshots');
      const snapshots = await fetchStatusSheetFromTflFeed();

      if (mode === 'daily') {
        const rollups = computeInMemoryRollupFallback(snapshots);
        const header = 'date_london,line_name,total_checks,good_checks,disrupted_checks,good_pct';
        const rows = rollups.daily.map(
          (r) =>
            `${r.dateLondon},"${r.lineName}",${r.totalChecks},${r.goodChecks},${r.disruptedChecks},${r.goodPct}`
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="tfl_daily_aggregates.csv"');
        res.send([header, ...rows].join('\n'));
        return;
      }

      const csv = buildWideCsvFromSnapshots(snapshots, 2500);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="tfl_snapshots_export.csv"');
      res.send(csv);
    } catch (err) {
      console.error('Export CSV error:', err);
      res.status(500).json({ error: 'Failed to export CSV archive.' });
    }
  });

  // Public Read-Only SQL Workbench Catalog & Query Endpoints (users/PII tables excluded; BEGIN READ ONLY enforced)
  app.get('/api/db/schema', async (_req, res) => {
    try {
      const catalog = await getArrangedDatasetCatalog();
      const liveTbl = catalog.datasets
        .find((d) => d.id === 'tfl_live')
        ?.tables.find((t) => t.tableName === 'current_line_status');
      if ((liveTbl?.rowCount ?? 0) === 0) {
        void (async () => {
          try {
            const dataset = await buildFullDataset();
            const forecast = buildForecastReport(dataset.snapshots);
            const dbEval = await getLatestEvalRunFromDb().catch(() => null);
            const latestEval = (dbEval?.resultsJson as EvalBenchmarkReport) || readLocalEvalFile();
            await syncLiveAndAnalyticsTablesToDb(dataset, forecast, latestEval);
          } catch {
            // background warm best-effort
          }
        })();
      }
      res.json(catalog);
    } catch (err: unknown) {
      console.error('Schema catalog error:', err);
      res.status(500).json({ error: 'Unable to load dataset catalog.' });
    }
  });

  app.post('/api/db/query', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rawSql = typeof req.body?.sql === 'string' ? req.body.sql : '';
      const result = await executeReadOnlySqlQuery(rawSql);
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Query execution failed.';
      res.status(400).json({ error: msg });
    }
  });

  // Protected Auth & Cloud SQL Warehouse Endpoints (Require Firebase Google Sign-In Bearer token)
  app.get('/api/db/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email || '',
        req.user!.name
      );
      res.json({ user });
    } catch (err: unknown) {
      console.error('Account sync error:', err);
      res.status(500).json({ error: 'Account sync failed.' });
    }
  });

  app.post('/api/db/sync', requireAuth, requireOwner, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(req.user!.uid, req.user!.email || '', req.user!.name);
      const backfill = await tflCollector.backfillHistoricalArchiveToPostgres(true);
      const livePoll = await tflCollector.pollLiveTflToPostgres();
      res.json({
        ok: true,
        backfillSnapshotsWritten: backfill.snapshotsWritten,
        backfillDisruptionsWritten: backfill.disruptionsWritten,
        livePollWritten: livePoll.written,
      });
    } catch (err: unknown) {
      console.error('Warehouse sync error:', err);
      res.status(500).json({ error: 'Warehouse sync failed.' });
    }
  });

  app.post('/api/db/causes/classify', requireAuth, requireOwner, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(req.user!.uid, req.user!.email || '', req.user!.name);
      const dataset = await buildFullDataset();
      const result = await classifyNewReasonsWithGemini(dataset.disruptions, dataset.liveLines, 50);
      const report = await buildCauseAnalyticsReport(dataset.disruptions, dataset.liveLines);
      res.json({ ok: true, ...result, report });
    } catch (err: unknown) {
      console.error('Cause classification error:', err);
      res.status(500).json({ error: 'Cause classification failed.' });
    }
  });

  app.patch('/api/db/causes/verify', requireAuth, requireOwner, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(req.user!.uid, req.user!.email || '', req.user!.name);
      const { reasonHash, category, humanVerified, verifiedNote } = req.body as {
        reasonHash?: string;
        category?: string;
        humanVerified?: boolean;
        verifiedNote?: string;
      };
      if (!reasonHash || !category || !CAUSE_CATEGORIES.includes(category as never)) {
        res.status(400).json({ error: 'Valid reasonHash and standardized category are required.' });
        return;
      }
      const updated = await verifyCauseLabelInDb({
        reasonHash,
        category,
        humanVerified: humanVerified !== false,
        verifiedByUid: req.user!.uid,
        verifiedNote,
      });
      if (!updated) {
        res.status(404).json({ error: 'Classification entry not found in warehouse.' });
        return;
      }
      res.json({ ok: true, updated });
    } catch (err: unknown) {
      console.error('Cause verify error:', err);
      res.status(500).json({ error: 'Failed to verify cause label.' });
    }
  });

  app.post('/api/db/evals/run', requireAuth, requireOwner, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(req.user!.uid, req.user!.email || '', req.user!.name);
      const dataset = await buildFullDataset();
      const maxQuestionsRaw = Number((req.body as { maxQuestions?: number })?.maxQuestions);
      const maxQuestions =
        !Number.isNaN(maxQuestionsRaw) && maxQuestionsRaw >= 5 && maxQuestionsRaw <= 50
          ? maxQuestionsRaw
          : 45;
      const report = await runSignalBoxEvalBenchmark(dataset, {
        runByUid: req.user!.uid,
        maxQuestions,
        persistToDb: true,
      });
      try {
        fs.writeFileSync(EVAL_RESULTS_FILE, JSON.stringify(report, null, 2));
      } catch {
        // non-fatal
      }
      res.json({ ok: true, report });
    } catch (err: unknown) {
      console.error('SignalBox evaluation error:', err);
      res.status(500).json({ error: 'SignalBox evaluation run failed.' });
    }
  });

  // Grounded Transport for London AI Chat endpoint with full dataset & tool access
  app.post('/api/chat', async (req, res) => {
    try {
      const body = req.body as ChatRequestBody;
      const incomingMessages = Array.isArray(body?.messages)
        ? body.messages
            .filter(
              (m): m is ChatMessageInput =>
                Boolean(
                  m &&
                    typeof m === 'object' &&
                    (m.role === 'user' || m.role === 'assistant') &&
                    typeof m.content === 'string' &&
                    m.content.trim().length > 0
                )
            )
            .slice(-14)
            .map((m) => ({
              role: m.role,
              content: m.content.trim().slice(0, 4000),
            }))
        : [];

      if (incomingMessages.length === 0) {
        res.status(400).json({ error: 'Please enter a question to ask the assistant.' });
        return;
      }

      const latestMessage = incomingMessages[incomingMessages.length - 1];
      if (!latestMessage || latestMessage.role !== 'user' || !latestMessage.content?.trim()) {
        res.status(400).json({ error: 'Latest message must be a non-empty user query.' });
        return;
      }

      const [serverLines, serverSnapshots, serverDisruptions] = await Promise.all([
        fetchLiveLinesFromTflFeed(),
        fetchStatusSheetFromTflFeed(),
        fetchDisruptionsSheetFromTflFeed(),
      ]);

      const rawClientLines = Array.isArray(body?.context?.lines)
        ? body.context!.lines!.slice(0, 30)
        : [];
      const clientLines = normalizeLiveLineItems(rawClientLines);
      const activeLines = serverLines.length > 0 ? serverLines : clientLines;

      const serverStations = await fetchMapStationsFromTflFeed(activeLines);
      const clientStations = Array.isArray(body?.context?.stations)
        ? normalizeStationsInput(body.context!.stations!.slice(0, 200))
        : [];
      const activeStations = clientStations.length > 0 ? clientStations : serverStations;

      const extraSnapshots = Array.isArray(body?.context?.extraSnapshots)
        ? normalizeStatusRows(body.context!.extraSnapshots!.slice(0, 200))
        : [];
      const extraDisruptions = Array.isArray(body?.context?.extraDisruptions)
        ? normalizeDisruptionRows(body.context!.extraDisruptions!.slice(0, 200))
        : [];

      const activeSnapshots = mergeSnapshots(serverSnapshots, extraSnapshots);
      const activeDisruptions = mergeDisruptions(serverDisruptions, extraDisruptions);

      const dataTimestamp =
        activeLines[0]?.updated || body?.context?.lastUpdated || new Date().toISOString();

      const dataset: ProjectDataset = {
        liveLines: activeLines,
        stations: activeStations,
        snapshots: activeSnapshots,
        disruptions: activeDisruptions,
        dataTimestamp,
        activeTab: body?.context?.activeTab,
      };

      const systemInstruction = buildSystemInstruction(dataset);

      const baseContents: Content[] = incomingMessages
        .filter((m) => m.content && m.content.trim().length > 0)
        .slice(-14)
        .map((m) => ({
          role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
          parts: [{ text: m.content.trim() }],
        }));

      const ai = getAiClient();
      const primaryModel = 'gemini-4-hydrogen';
      const fallbackModel = 'gemini-3.1-flash-lite';
      let usedModel = primaryModel;
      let replyText: string;

      try {
        replyText = await runGroundedChatWithTools(
          ai,
          primaryModel,
          systemInstruction,
          baseContents,
          dataset
        );
      } catch (primaryErr) {
        const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
          usedModel = fallbackModel;
          replyText = await runGroundedChatWithTools(
            ai,
            fallbackModel,
            systemInstruction,
            baseContents,
            dataset
          );
        } else {
          throw primaryErr;
        }
      }

      const disruptedCount = activeLines.filter(
        (l) => getStatusSeverity(l.status) !== 'good'
      ).length;

      res.json({
        reply: replyText,
        model: usedModel,
        dataTimestamp,
        lineCount: activeLines.length,
        disruptedCount,
        snapshotCount: activeSnapshots.length,
        disruptionCount: activeDisruptions.length,
        stationCount: activeStations.length,
      });
    } catch (err: unknown) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      console.error('Chat API error:', rawMessage);

      let statusCode = 500;
      let friendlyMessage =
        'SignalBox could not complete your request right now. Please try again in a moment.';

      if (rawMessage.includes('GEMINI_API_KEY is missing')) {
        statusCode = 500;
        friendlyMessage =
          'Server API key is not configured. Please check GEMINI_API_KEY in Settings > Secrets.';
      } else if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('400')) {
        statusCode = 400;
        friendlyMessage =
          'The configured Gemini API key appears invalid. Please verify your API key in Settings > Secrets.';
      } else if (rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('403')) {
        statusCode = 403;
        friendlyMessage =
          'Permission denied by the Gemini API. Please check your API key permissions in Settings > Secrets.';
      } else if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
        statusCode = 429;
        friendlyMessage =
          'Rate limit reached on the Gemini API. Please wait a few seconds before sending another question.';
      } else if (rawMessage.includes('503') || rawMessage.includes('UNAVAILABLE')) {
        statusCode = 503;
        friendlyMessage =
          'The Gemini AI service is temporarily experiencing high demand. Please retry in a few seconds.';
      }

      res.status(statusCode).json({ error: friendlyMessage });
    }
  });

  // Vite middleware in development, static files in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath, { dotfiles: 'ignore', index: false }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Transport for London server listening on http://0.0.0.0:${PORT}`);

    // Scheduled 60s TfL collector (warm DB connection first, then run startup tasks sequentially)
    setTimeout(() => {
      void (async () => {
        await warmUpDatabase();
        await ensureArrangedSqlDatasets().catch(() => {});
        await tflCollector.backfillHistoricalArchiveToPostgres(false).catch(() => {});
        await tflCollector.pollLiveTflToPostgres().catch(() => {});
        try {
          const dataset = await buildFullDataset();
          const forecast = buildForecastReport(dataset.snapshots);
          const dbEval = await getLatestEvalRunFromDb().catch(() => null);
          const latestEval = (dbEval?.resultsJson as EvalBenchmarkReport) || readLocalEvalFile();
          await syncLiveAndAnalyticsTablesToDb(dataset, forecast, latestEval);
        } catch {
          // non-fatal background warm
        }
      })();
    }, 3000);

    setInterval(() => {
      void tflCollector.pollLiveTflToPostgres().catch(() => {});
    }, 60_000);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
