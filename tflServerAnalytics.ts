import { Type } from "@google/genai";
import type { FunctionDeclaration } from "@google/genai";

export interface ServerLineStatusItem {
  line: string;
  status: string;
  severity?: number | string;
  reason: string;
  disruptionCategory?: string;
  closureText?: string;
  statusSince?: string;
  updated: string;
}

export interface ServerStationItem {
  name: string;
  lat?: number;
  lon?: number;
  lines: string[];
  status: string;
  severity?: number | string;
  reason?: string;
}

export interface ServerStatusSnapshot {
  snapshotId: string;
  timestampUtc: string;
  timestampMs: number;
  dateLondon: string;
  timeLondon: string;
  weekday: string;
  hourLondon: number;
  isoWeek: string;
  monthKey: string;
  quarterKey: string;
  yearKey: string;
  statuses: Record<string, string>;
}

export interface ServerDisruptionItem {
  id: string;
  snapshotId: string;
  timestampUtc: string;
  timestampMs: number;
  dateLondon: string;
  timeLondon: string;
  weekday: string;
  hourLondon: number;
  isoWeek: string;
  monthKey: string;
  quarterKey: string;
  yearKey: string;
  line: string;
  event: string;
  status: string;
  severityCode: number | null;
  reason: string;
  disruptionCategory: string;
  disruptionDescription: string;
  closureText: string;
  statusSinceUtc: string;
  durationMinutes: number | null;
}

export interface ProjectDataset {
  liveLines: ServerLineStatusItem[];
  stations: ServerStationItem[];
  snapshots: ServerStatusSnapshot[];
  disruptions: ServerDisruptionItem[];
  dataTimestamp: string;
  activeTab?: string;
}

export const STANDARD_LINES = [
  "Bakerloo",
  "Central",
  "Circle",
  "District",
  "Hammersmith & City",
  "Jubilee",
  "Metropolitan",
  "Northern",
  "Piccadilly",
  "Victoria",
  "Waterloo & City",
];

export const LINE_META: Record<string, { terminalRoute: string; openedYear?: number }> = {
  Bakerloo: { terminalRoute: "Harrow & Wealdstone <-> Elephant & Castle", openedYear: 1906 },
  Central: { terminalRoute: "West Ruislip / Ealing Broadway <-> Epping", openedYear: 1900 },
  Circle: { terminalRoute: "Hammersmith <-> Edgware Road (via Aldgate)", openedYear: 1884 },
  District: { terminalRoute: "Richmond / Wimbledon / Ealing <-> Upminster", openedYear: 1868 },
  "Hammersmith & City": { terminalRoute: "Hammersmith <-> Barking", openedYear: 1864 },
  Jubilee: { terminalRoute: "Stanmore <-> Stratford", openedYear: 1979 },
  Metropolitan: { terminalRoute: "Aldgate <-> Amersham / Chesham / Uxbridge / Watford", openedYear: 1863 },
  Northern: { terminalRoute: "Edgware / High Barnet <-> Morden / Battersea Power Stn", openedYear: 1890 },
  Piccadilly: { terminalRoute: "Cockfosters <-> Heathrow Terminals / Uxbridge", openedYear: 1906 },
  Victoria: { terminalRoute: "Walthamstow Central <-> Brixton", openedYear: 1968 },
  "Waterloo & City": { terminalRoute: "Waterloo <-> Bank", openedYear: 1898 },
  "Elizabeth line": { terminalRoute: "Reading / Heathrow <-> Abbey Wood / Shenfield", openedYear: 2022 },
  "London Overground": { terminalRoute: "Highbury & Islington <-> New Cross / West Croydon", openedYear: 2007 },
  DLR: { terminalRoute: "Bank / Tower Gateway <-> Lewisham / Woolwich / Stratford", openedYear: 1987 },
};

const LONDON_PARTS_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "long",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const METADATA_KEYS = new Set([
  "timestamp_utc",
  "timestamp_london",
  "date_london",
  "time_london",
  "weekday",
  "hour_london",
  "snapshot_id",
  "fetchedat",
  "updated",
]);

const WEEKDAYS_ORDER = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export function normalizeLineName(raw?: string | null): string {
  const clean = (raw || "").toLowerCase().replace(/[\-_]/g, " ").trim();
  if (!clean) return "";
  if (clean.includes("waterloo")) return "Waterloo & City";
  if (clean.includes("hammersmith")) return "Hammersmith & City";
  if (clean.includes("bakerloo")) return "Bakerloo";
  if (clean.includes("central")) return "Central";
  if (clean.includes("circle")) return "Circle";
  if (clean.includes("district")) return "District";
  if (clean.includes("jubilee")) return "Jubilee";
  if (clean.includes("metropolitan")) return "Metropolitan";
  if (clean.includes("northern")) return "Northern";
  if (clean.includes("piccadilly")) return "Piccadilly";
  if (clean.includes("victoria")) return "Victoria";
  if (clean.includes("elizabeth")) return "Elizabeth line";
  if (clean.includes("overground")) return "London Overground";
  if (clean.includes("dlr")) return "DLR";
  return (raw || "").trim();
}

export function getStatusSeverity(status?: string | null): "good" | "minor" | "severe" | "grey" {
  if (!status || typeof status !== "string") return "grey";
  const s = status.toLowerCase().trim();
  if (!s || s === "unknown" || s === "missing" || s === "n/a") return "grey";
  if (s === "good service" || s.includes("good") || s.includes("normal")) return "good";
  if (
    s.includes("minor") ||
    s.includes("part closure") ||
    s.includes("reduced") ||
    s.includes("special")
  ) {
    return "minor";
  }
  return "severe";
}

function getIsoWeekKey(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function extractLondonCalendarParts(rawTimestamp: unknown, fallbackDate?: unknown) {
  let ms = NaN;
  let isoStr = "";

  if (typeof rawTimestamp === "string" && rawTimestamp.trim()) {
    const parsed = Date.parse(rawTimestamp.trim());
    if (!Number.isNaN(parsed)) {
      ms = parsed;
      isoStr = new Date(parsed).toISOString();
    }
  }

  if (Number.isNaN(ms) && typeof fallbackDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(fallbackDate.trim())) {
    const dStr = fallbackDate.trim().slice(0, 10);
    const parsed = Date.parse(`${dStr}T12:00:00Z`);
    if (!Number.isNaN(parsed)) {
      ms = parsed;
      isoStr = `${dStr}T12:00:00.000Z`;
    }
  }

  if (Number.isNaN(ms)) return null;

  const parts = LONDON_PARTS_FORMATTER.formatToParts(new Date(ms));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }

  const yearNum = Number(map.year);
  const monthNum = Number(map.month);
  const dayNum = Number(map.day);
  const hourNum = Number(map.hour) % 24;

  const dateLondon = `${map.year}-${map.month}-${map.day}`;
  const timeLondon = `${String(hourNum).padStart(2, "0")}:${map.minute}:${map.second}`;
  const quarter = Math.floor((monthNum - 1) / 3) + 1;

  return {
    timestampUtc: isoStr,
    timestampMs: ms,
    dateLondon,
    timeLondon,
    weekday: map.weekday || "Monday",
    hourLondon: hourNum,
    isoWeek: getIsoWeekKey(yearNum, monthNum, dayNum),
    monthKey: `${map.year}-${map.month}`,
    quarterKey: `${map.year}-Q${quarter}`,
    yearKey: map.year,
  };
}

export function normalizeLiveLineItems(raw: unknown[]): ServerLineStatusItem[] {
  const nowIso = new Date().toISOString();
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => {
      const line = normalizeLineName(String(item.line || item.name || item.id || "Unknown Line"));
      const statusSinceRaw = String(item.statusSince || item.status_since_utc || "").trim();
      const statusSince =
        statusSinceRaw.startsWith("0001-") ||
        statusSinceRaw.startsWith("2000-") ||
        statusSinceRaw.startsWith("2001-")
          ? ""
          : statusSinceRaw;
      return {
        line: line || "Unknown Line",
        status: String(item.status || "Unknown").trim(),
        severity:
          item.severity !== undefined
            ? (item.severity as number | string)
            : item.severity_code !== undefined
            ? (item.severity_code as number | string)
            : undefined,
        reason: String(item.reason || item.disruptionDescription || item.closureText || "").trim(),
        disruptionCategory: String(item.disruptionCategory || item.disruption_category || "").trim(),
        closureText: String(item.closureText || item.closure_text || "").trim(),
        statusSince,
        updated: String(item.updated || item.fetchedAt || item.timestamp || nowIso),
      };
    });
}

export function normalizeStatusRows(raw: unknown[]): ServerStatusSnapshot[] {
  const result: ServerStatusSnapshot[] = [];
  const seen = new Set<string>();

  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const cal = extractLondonCalendarParts(
      rec.timestamp_utc || rec.timestampUtc || rec.fetchedAt || rec.updated,
      rec.date_london || rec.dateLondon
    );
    if (!cal) continue;

    const statuses: Record<string, string> = {};
    if (rec.statuses && typeof rec.statuses === "object") {
      for (const [k, v] of Object.entries(rec.statuses as Record<string, unknown>)) {
        if (typeof v === "string" && v.trim()) {
          statuses[normalizeLineName(k)] = v.trim();
        }
      }
    } else {
      for (const [k, v] of Object.entries(rec)) {
        if (METADATA_KEYS.has(k.toLowerCase())) continue;
        if (typeof v !== "string" || !v.trim()) continue;
        statuses[normalizeLineName(k)] = v.trim();
      }
    }

    if (Object.keys(statuses).length === 0) continue;

    const snapshotId = String(rec.snapshot_id || rec.snapshotId || cal.timestampMs).trim();
    const dedup = `${snapshotId}_${cal.timestampMs}`;
    if (seen.has(dedup)) continue;
    seen.add(dedup);

    result.push({
      snapshotId,
      ...cal,
      statuses,
    });
  }

  return result.sort((a, b) => a.timestampMs - b.timestampMs);
}

export function normalizeDisruptionRows(raw: unknown[]): ServerDisruptionItem[] {
  const items: ServerDisruptionItem[] = [];

  raw.forEach((row, idx) => {
    if (!row || typeof row !== "object") return;
    const rec = row as Record<string, unknown>;
    const cal = extractLondonCalendarParts(
      rec.timestamp_utc || rec.timestampUtc || rec.fetchedAt || rec.updated,
      rec.date_london || rec.dateLondon
    );
    if (!cal) return;

    const rawLine = String(rec.line || rec.line_name || rec.name || rec.line_id || "").trim();
    if (!rawLine) return;
    const line = normalizeLineName(rawLine);

    const snapshotId = String(rec.snapshot_id || rec.snapshotId || cal.timestampMs).trim();
    const event = String(rec.event || "changed").trim().toLowerCase();
    const status = String(rec.status || "Unknown").trim();
    const sevVal = rec.severity_code ?? rec.severityCode;
    const sevNum = sevVal !== undefined && sevVal !== null && sevVal !== "" ? Number(sevVal) : null;
    const reason = String(rec.reason || "").trim();
    const disruptionDescription = String(
      rec.disruption_description || rec.disruptionDescription || reason || ""
    ).trim();
    const closureText = String(rec.closure_text || rec.closureText || "").trim();
    const disruptionCategory = String(
      rec.disruption_category || rec.disruptionCategory || ""
    ).trim();
    const statusSinceRaw = String(rec.status_since_utc || rec.statusSinceUtc || "").trim();
    const statusSinceUtc =
      statusSinceRaw.startsWith("2000-") ||
      statusSinceRaw.startsWith("2001-") ||
      statusSinceRaw.startsWith("0001-")
        ? ""
        : statusSinceRaw;

    items.push({
      id: `${snapshotId}-${line}-${event}-${idx}`,
      snapshotId,
      ...cal,
      line,
      event,
      status,
      severityCode: sevNum !== null && !Number.isNaN(sevNum) ? sevNum : null,
      reason: reason || disruptionDescription,
      disruptionCategory,
      disruptionDescription,
      closureText,
      statusSinceUtc,
      durationMinutes: null,
    });
  });

  items.sort((a, b) => a.timestampMs - b.timestampMs);
  const activeStartByLine = new Map<string, number>();

  for (const item of items) {
    if (item.event === "started" || item.event === "changed") {
      if (!activeStartByLine.has(item.line)) {
        activeStartByLine.set(item.line, item.timestampMs);
      }
    } else if (item.event === "resolved") {
      const startMs = activeStartByLine.get(item.line);
      if (startMs !== undefined && item.timestampMs >= startMs) {
        item.durationMinutes = Math.max(1, Math.round((item.timestampMs - startMs) / 60000));
        activeStartByLine.delete(item.line);
      }
    }
  }

  return items;
}

export function getAvailableCoverage(dataset: ProjectDataset) {
  const days = new Set<string>();
  const weeks = new Set<string>();
  const months = new Set<string>();
  const quarters = new Set<string>();
  const years = new Set<string>();

  for (const s of dataset.snapshots) {
    days.add(s.dateLondon);
    weeks.add(s.isoWeek);
    months.add(s.monthKey);
    quarters.add(s.quarterKey);
    years.add(s.yearKey);
  }
  for (const d of dataset.disruptions) {
    days.add(d.dateLondon);
    weeks.add(d.isoWeek);
    months.add(d.monthKey);
    quarters.add(d.quarterKey);
    years.add(d.yearKey);
  }

  const desc = (a: string, b: string) => b.localeCompare(a);
  return {
    days: Array.from(days).sort(desc),
    weeks: Array.from(weeks).sort(desc),
    months: Array.from(months).sort(desc),
    quarters: Array.from(quarters).sort(desc),
    years: Array.from(years).sort(desc),
    snapshotCount: dataset.snapshots.length,
    disruptionCount: dataset.disruptions.length,
    stationCount: dataset.stations.length,
  };
}

function matchesTimeframeFilter(
  cal: { dateLondon: string; isoWeek: string; monthKey: string; quarterKey: string; yearKey: string },
  args: {
    timeframe?: string;
    value?: string;
    startDate?: string;
    endDate?: string;
  },
  latestDay?: string
): boolean {
  const mode = (args.timeframe || "all").toLowerCase();
  const val = (args.value || "").trim();

  if (mode === "all") return true;
  if (mode === "day") {
    const target = val || latestDay || "";
    return target ? cal.dateLondon === target : true;
  }
  if (mode === "week") {
    if (!val) return true;
    return cal.isoWeek.toLowerCase() === val.toLowerCase();
  }
  if (mode === "month") {
    return val ? cal.monthKey === val : true;
  }
  if (mode === "quarter") {
    return val ? cal.quarterKey.toUpperCase() === val.toUpperCase() : true;
  }
  if (mode === "year") {
    return val ? cal.yearKey === val : true;
  }
  if (mode === "custom") {
    if (args.startDate && cal.dateLondon < args.startDate) return false;
    if (args.endDate && cal.dateLondon > args.endDate) return false;
    return true;
  }
  return true;
}

export const PROJECT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "get_live_line_status",
    description:
      "Get the real-time live status, disruption reason, category, closure text, terminal route, and metadata for all London Underground lines or a specific line.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        line: {
          type: Type.STRING,
          description:
            "Optional line name (e.g. 'Bakerloo', 'Central', 'District'). Leave empty to get all lines.",
        },
      },
    },
  },
  {
    name: "query_performance_analytics",
    description:
      "Compute exact historical performance metrics from the Status and Disruptions sheets across any timeframe (exact day, week, month, quarter, year, custom date range, or all recorded history) for all lines or a single line. Includes Good Service %, Minor/Severe %, snapshot counts, disruption started/changed/resolved counts, average incident duration, and optional hourly, weekday, or daily trend breakdowns.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        timeframe: {
          type: Type.STRING,
          description:
            "One of: 'day', 'week', 'month', 'quarter', 'year', 'custom', 'all'. Defaults to 'all'.",
        },
        value: {
          type: Type.STRING,
          description:
            "Target period value matching timeframe: 'YYYY-MM-DD' for day, 'YYYY-Www' for week (e.g. '2026-W47'), 'YYYY-MM' for month, 'YYYY-Q1'..'YYYY-Q4' for quarter, 'YYYY' for year.",
        },
        startDate: {
          type: Type.STRING,
          description: "Start date 'YYYY-MM-DD' when timeframe is 'custom'.",
        },
        endDate: {
          type: Type.STRING,
          description: "End date 'YYYY-MM-DD' when timeframe is 'custom'.",
        },
        line: {
          type: Type.STRING,
          description: "Optional specific line name or 'all' for every line.",
        },
        includeHourlyBreakdown: {
          type: Type.BOOLEAN,
          description: "Set true to include hour-by-hour (00..23 London time) Good Service percentages.",
        },
        includeWeekdayBreakdown: {
          type: Type.BOOLEAN,
          description: "Set true to include Monday-Sunday weekday reliability percentages.",
        },
        includeTrendBuckets: {
          type: Type.BOOLEAN,
          description: "Set true to include per-day (or per-month for yearly) reliability trend buckets.",
        },
      },
    },
  },
  {
    name: "query_disruption_events",
    description:
      "Search and inspect exact transition events ('started', 'changed', 'resolved') from the Disruptions sheet, including London timestamps, severity codes, categories, full reasons, closure text, snapshot IDs, and resolved incident durations.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        line: {
          type: Type.STRING,
          description: "Optional line name to filter disruption events.",
        },
        event: {
          type: Type.STRING,
          description: "Optional event filter: 'started', 'changed', 'resolved', or 'all'.",
        },
        date: {
          type: Type.STRING,
          description: "Optional exact London date 'YYYY-MM-DD'.",
        },
        startDate: {
          type: Type.STRING,
          description: "Optional start date 'YYYY-MM-DD'.",
        },
        endDate: {
          type: Type.STRING,
          description: "Optional end date 'YYYY-MM-DD'.",
        },
        searchText: {
          type: Type.STRING,
          description: "Optional keyword to match in reason, closureText, or snapshotId (e.g. 'Willesden', 'Leytonstone', 'signal').",
        },
        limit: {
          type: Type.NUMBER,
          description: "Max events to return (default 40, max 100).",
        },
      },
    },
  },
  {
    name: "lookup_status_snapshots",
    description:
      "Inspect exact minute-by-minute rows from the Status sheet for a specific date, London hour, time window, snapshot ID, or non-good periods.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          description: "London date 'YYYY-MM-DD'.",
        },
        hour: {
          type: Type.NUMBER,
          description: "London hour 0-23 (e.g. 14 for 14:00-14:59).",
        },
        startTime: {
          type: Type.STRING,
          description: "Optional start London time 'HH:mm' (e.g. '09:00').",
        },
        endTime: {
          type: Type.STRING,
          description: "Optional end London time 'HH:mm' (e.g. '10:30').",
        },
        line: {
          type: Type.STRING,
          description: "Optional specific line to project instead of all 11 lines.",
        },
        onlyNonGood: {
          type: Type.BOOLEAN,
          description: "If true, only return snapshots where the target line (or any line) was not Good Service.",
        },
        snapshotId: {
          type: Type.STRING,
          description: "Optional exact snapshot_id to look up.",
        },
        limit: {
          type: Type.NUMBER,
          description: "Max snapshots to return (default 30, max 80).",
        },
      },
    },
  },
  {
    name: "query_stations_and_routes",
    description:
      "Search London Underground stations from the Map dataset by station name, served line, or status ('good', 'disrupted', 'all') to get exact interchange lines, coordinates, current status, and disruption reason.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        stationQuery: {
          type: Type.STRING,
          description: "Partial or full station name (e.g. 'King', 'Waterloo', 'Leytonstone').",
        },
        line: {
          type: Type.STRING,
          description: "Optional line name to list stations served by that line.",
        },
        statusFilter: {
          type: Type.STRING,
          description: "One of: 'all', 'disrupted', 'good'. Defaults to 'all'.",
        },
        limit: {
          type: Type.NUMBER,
          description: "Max stations to return (default 35, max 100).",
        },
      },
    },
  },
];

export function executeProjectTool(
  toolName: string,
  rawArgs: Record<string, unknown> | undefined,
  dataset: ProjectDataset
): Record<string, unknown> {
  const args = rawArgs || {};

  if (toolName === "get_live_line_status") {
    const requestedLine = typeof args.line === "string" ? normalizeLineName(args.line) : "";
    const filtered = requestedLine
      ? dataset.liveLines.filter((l) => l.line.toLowerCase() === requestedLine.toLowerCase())
      : dataset.liveLines;

    return {
      dataTimestamp: dataset.dataTimestamp,
      count: filtered.length,
      lines: filtered.map((l) => ({
        ...l,
        terminalRoute: LINE_META[l.line]?.terminalRoute || "",
        openedYear: LINE_META[l.line]?.openedYear || null,
      })),
    };
  }

  if (toolName === "query_performance_analytics") {
    const coverage = getAvailableCoverage(dataset);
    const latestDay = coverage.days[0];
    const timeframe = typeof args.timeframe === "string" ? args.timeframe : "all";
    const value = typeof args.value === "string" ? args.value : undefined;
    const startDate = typeof args.startDate === "string" ? args.startDate : undefined;
    const endDate = typeof args.endDate === "string" ? args.endDate : undefined;
    const requestedLine =
      typeof args.line === "string" && args.line.toLowerCase() !== "all"
        ? normalizeLineName(args.line)
        : "all";

    const snaps = dataset.snapshots.filter((s) =>
      matchesTimeframeFilter(s, { timeframe, value, startDate, endDate }, latestDay)
    );
    const dis = dataset.disruptions.filter((d) =>
      matchesTimeframeFilter(d, { timeframe, value, startDate, endDate }, latestDay)
    );

    const linesToAnalyze =
      requestedLine === "all"
        ? Array.from(
            new Set([
              ...STANDARD_LINES,
              ...snaps.flatMap((s) => Object.keys(s.statuses)),
              ...dis.map((d) => d.line),
            ])
          )
        : [requestedLine];

    const lineSummaries = linesToAnalyze
      .map((line) => {
        let totalSnapshots = 0;
        let goodCount = 0;
        let minorCount = 0;
        let severeCount = 0;
        const nonGoodCounts = new Map<string, number>();

        for (const s of snaps) {
          const st = s.statuses[line];
          if (!st) continue;
          totalSnapshots++;
          const sev = getStatusSeverity(st);
          if (sev === "good") goodCount++;
          else if (sev === "minor") minorCount++;
          else if (sev === "severe") severeCount++;
          if (sev !== "good" && sev !== "grey") {
            nonGoodCounts.set(st, (nonGoodCounts.get(st) || 0) + 1);
          }
        }

        let mostCommonNonGoodStatus: string | null = null;
        let maxNonGood = 0;
        nonGoodCounts.forEach((c, st) => {
          if (c > maxNonGood) {
            maxNonGood = c;
            mostCommonNonGoodStatus = st;
          }
        });

        const lineDisruptions = dis.filter((d) => d.line === line);
        const startedCount = lineDisruptions.filter((d) => d.event === "started").length;
        const changedCount = lineDisruptions.filter((d) => d.event === "changed").length;
        const resolvedWithDur = lineDisruptions.filter(
          (d) => d.event === "resolved" && typeof d.durationMinutes === "number"
        );
        const avgIncidentMinutes =
          resolvedWithDur.length > 0
            ? Math.round(
                resolvedWithDur.reduce((acc, d) => acc + (d.durationMinutes || 0), 0) /
                  resolvedWithDur.length
              )
            : null;

        if (totalSnapshots === 0 && lineDisruptions.length === 0) return null;

        return {
          line,
          totalSnapshots,
          goodCount,
          minorCount,
          severeCount,
          goodPercentage: totalSnapshots > 0 ? Math.round((goodCount / totalSnapshots) * 1000) / 10 : 100,
          minorPercentage: totalSnapshots > 0 ? Math.round((minorCount / totalSnapshots) * 1000) / 10 : 0,
          severePercentage: totalSnapshots > 0 ? Math.round((severeCount / totalSnapshots) * 1000) / 10 : 0,
          mostCommonNonGoodStatus,
          disruptionEventsCount: lineDisruptions.length,
          startedCount,
          changedCount,
          resolvedCount: lineDisruptions.filter((d) => d.event === "resolved").length,
          avgIncidentMinutes,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.goodPercentage - b.goodPercentage || a.line.localeCompare(b.line));

    const totalChecks = lineSummaries.reduce((a, l) => a + l.totalSnapshots, 0);
    const totalGood = lineSummaries.reduce((a, l) => a + l.goodCount, 0);
    const totalMinor = lineSummaries.reduce((a, l) => a + l.minorCount, 0);
    const totalSevere = lineSummaries.reduce((a, l) => a + l.severeCount, 0);

    const out: Record<string, unknown> = {
      scope: {
        timeframe,
        value: value || (timeframe === "day" ? latestDay : "all"),
        startDate: startDate || null,
        endDate: endDate || null,
        line: requestedLine,
      },
      availableCoverage: coverage,
      networkSummary: {
        snapshotRowsMatched: snaps.length,
        totalLineChecks: totalChecks,
        goodPercentage: totalChecks > 0 ? Math.round((totalGood / totalChecks) * 1000) / 10 : 100,
        minorPercentage: totalChecks > 0 ? Math.round((totalMinor / totalChecks) * 1000) / 10 : 0,
        severePercentage: totalChecks > 0 ? Math.round((totalSevere / totalChecks) * 1000) / 10 : 0,
        disruptionEventsMatched:
          requestedLine === "all" ? dis.length : dis.filter((d) => d.line === requestedLine).length,
      },
      linePerformance: lineSummaries,
    };

    if (args.includeHourlyBreakdown) {
      const hours = Array.from({ length: 24 }, (_, hour) => {
        let total = 0;
        let good = 0;
        let minor = 0;
        let severe = 0;
        for (const s of snaps) {
          if (s.hourLondon !== hour) continue;
          const entries =
            requestedLine === "all"
              ? Object.values(s.statuses)
              : s.statuses[requestedLine]
              ? [s.statuses[requestedLine]]
              : [];
          for (const st of entries) {
            total++;
            const sev = getStatusSeverity(st);
            if (sev === "good") good++;
            else if (sev === "minor") minor++;
            else if (sev === "severe") severe++;
          }
        }
        return {
          hourLondon: hour,
          label: `${String(hour).padStart(2, "0")}:00`,
          totalChecks: total,
          goodPercentage: total > 0 ? Math.round((good / total) * 1000) / 10 : null,
          minorPercentage: total > 0 ? Math.round((minor / total) * 1000) / 10 : null,
          severePercentage: total > 0 ? Math.round((severe / total) * 1000) / 10 : null,
        };
      }).filter((h) => h.totalChecks > 0);
      out.hourlyBreakdown = hours;
    }

    if (args.includeWeekdayBreakdown) {
      out.weekdayBreakdown = WEEKDAYS_ORDER.map((wd) => {
        let total = 0;
        let good = 0;
        for (const s of snaps) {
          if (s.weekday !== wd) continue;
          const entries =
            requestedLine === "all"
              ? Object.values(s.statuses)
              : s.statuses[requestedLine]
              ? [s.statuses[requestedLine]]
              : [];
          for (const st of entries) {
            total++;
            if (getStatusSeverity(st) === "good") good++;
          }
        }
        const disruptionCount = dis.filter(
          (d) =>
            d.weekday === wd &&
            d.event !== "resolved" &&
            (requestedLine === "all" || d.line === requestedLine)
        ).length;
        return {
          weekday: wd,
          totalChecks: total,
          goodPercentage: total > 0 ? Math.round((good / total) * 1000) / 10 : null,
          disruptionCount,
        };
      }).filter((w) => w.totalChecks > 0 || w.disruptionCount > 0);
    }

    if (args.includeTrendBuckets) {
      const useMonthly = timeframe === "year";
      const bucketMap = new Map<
        string,
        { total: number; good: number; minor: number; severe: number; disruptions: number }
      >();
      for (const s of snaps) {
        const key = useMonthly ? s.monthKey : s.dateLondon;
        let b = bucketMap.get(key);
        if (!b) {
          b = { total: 0, good: 0, minor: 0, severe: 0, disruptions: 0 };
          bucketMap.set(key, b);
        }
        const entries =
          requestedLine === "all"
            ? Object.values(s.statuses)
            : s.statuses[requestedLine]
            ? [s.statuses[requestedLine]]
            : [];
        for (const st of entries) {
          b.total++;
          const sev = getStatusSeverity(st);
          if (sev === "good") b.good++;
          else if (sev === "minor") b.minor++;
          else if (sev === "severe") b.severe++;
        }
      }
      for (const d of dis) {
        if (d.event === "resolved") continue;
        if (requestedLine !== "all" && d.line !== requestedLine) continue;
        const key = useMonthly ? d.monthKey : d.dateLondon;
        let b = bucketMap.get(key);
        if (!b) {
          b = { total: 0, good: 0, minor: 0, severe: 0, disruptions: 0 };
          bucketMap.set(key, b);
        }
        b.disruptions++;
      }
      out.trendBuckets = Array.from(bucketMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([period, b]) => ({
          period,
          totalChecks: b.total,
          goodPercentage: b.total > 0 ? Math.round((b.good / b.total) * 1000) / 10 : 100,
          minorPercentage: b.total > 0 ? Math.round((b.minor / b.total) * 1000) / 10 : 0,
          severePercentage: b.total > 0 ? Math.round((b.severe / b.total) * 1000) / 10 : 0,
          disruptionEvents: b.disruptions,
        }));
    }

    return out;
  }

  if (toolName === "query_disruption_events") {
    const requestedLine =
      typeof args.line === "string" && args.line.toLowerCase() !== "all"
        ? normalizeLineName(args.line)
        : "";
    const eventFilter = typeof args.event === "string" ? args.event.toLowerCase().trim() : "all";
    const dateFilter = typeof args.date === "string" ? args.date.trim() : "";
    const startDate = typeof args.startDate === "string" ? args.startDate.trim() : "";
    const endDate = typeof args.endDate === "string" ? args.endDate.trim() : "";
    const searchText = typeof args.searchText === "string" ? args.searchText.toLowerCase().trim() : "";
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 40));

    const matches = dataset.disruptions.filter((d) => {
      if (requestedLine && d.line.toLowerCase() !== requestedLine.toLowerCase()) return false;
      if (eventFilter && eventFilter !== "all" && d.event !== eventFilter) return false;
      if (dateFilter && d.dateLondon !== dateFilter) return false;
      if (startDate && d.dateLondon < startDate) return false;
      if (endDate && d.dateLondon > endDate) return false;
      if (searchText) {
        const hay = `${d.line} ${d.status} ${d.reason} ${d.disruptionDescription} ${d.closureText} ${d.disruptionCategory} ${d.snapshotId}`.toLowerCase();
        if (!hay.includes(searchText)) return false;
      }
      return true;
    });

    const sliced = matches.slice(-limit);
    return {
      totalMatched: matches.length,
      returned: sliced.length,
      events: sliced.map((d) => ({
        dateLondon: d.dateLondon,
        timeLondon: d.timeLondon,
        weekday: d.weekday,
        line: d.line,
        event: d.event,
        status: d.status,
        severityCode: d.severityCode,
        disruptionCategory: d.disruptionCategory,
        reason: d.reason,
        closureText: d.closureText,
        durationMinutes: d.durationMinutes,
        snapshotId: d.snapshotId,
      })),
    };
  }

  if (toolName === "lookup_status_snapshots") {
    const dateFilter = typeof args.date === "string" ? args.date.trim() : "";
    const hourFilter =
      args.hour !== undefined && args.hour !== null && !Number.isNaN(Number(args.hour))
        ? Number(args.hour)
        : null;
    const startTime = typeof args.startTime === "string" ? args.startTime.trim() : "";
    const endTime = typeof args.endTime === "string" ? args.endTime.trim() : "";
    const requestedLine =
      typeof args.line === "string" && args.line.toLowerCase() !== "all"
        ? normalizeLineName(args.line)
        : "";
    const onlyNonGood = Boolean(args.onlyNonGood);
    const snapshotIdFilter = typeof args.snapshotId === "string" ? args.snapshotId.trim() : "";
    const limit = Math.min(80, Math.max(1, Number(args.limit) || 30));

    const matched = dataset.snapshots.filter((s) => {
      if (snapshotIdFilter && s.snapshotId !== snapshotIdFilter) return false;
      if (dateFilter && s.dateLondon !== dateFilter) return false;
      if (hourFilter !== null && s.hourLondon !== hourFilter) return false;
      const hhmm = s.timeLondon.slice(0, 5);
      if (startTime && hhmm < startTime) return false;
      if (endTime && hhmm > endTime) return false;
      if (onlyNonGood) {
        if (requestedLine) {
          const st = s.statuses[requestedLine];
          if (!st || getStatusSeverity(st) === "good") return false;
        } else {
          const hasAnyNonGood = Object.values(s.statuses).some(
            (st) => getStatusSeverity(st) !== "good"
          );
          if (!hasAnyNonGood) return false;
        }
      }
      return true;
    });

    // If too many rows match, sample evenly or take the latest `limit`
    const step = matched.length > limit ? Math.ceil(matched.length / limit) : 1;
    const sampled =
      step === 1
        ? matched
        : matched.filter((_, idx) => idx % step === 0 || idx === matched.length - 1).slice(0, limit);

    return {
      totalMatched: matched.length,
      returned: sampled.length,
      note: step > 1 ? `Sampled 1 of every ${step} matching snapshots chronologically.` : undefined,
      snapshots: sampled.map((s) => ({
        snapshotId: s.snapshotId,
        dateLondon: s.dateLondon,
        timeLondon: s.timeLondon,
        weekday: s.weekday,
        hourLondon: s.hourLondon,
        statuses: requestedLine
          ? { [requestedLine]: s.statuses[requestedLine] || "Unknown" }
          : s.statuses,
      })),
    };
  }

  if (toolName === "query_stations_and_routes") {
    const q = typeof args.stationQuery === "string" ? args.stationQuery.toLowerCase().trim() : "";
    const lineFilter =
      typeof args.line === "string" && args.line.toLowerCase() !== "all"
        ? normalizeLineName(args.line).toLowerCase()
        : "";
    const statusFilter =
      typeof args.statusFilter === "string" ? args.statusFilter.toLowerCase().trim() : "all";
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 35));

    const matched = dataset.stations.filter((st) => {
      if (q && !st.name.toLowerCase().includes(q)) return false;
      if (lineFilter) {
        const servesLine = (st.lines || []).some(
          (l) => normalizeLineName(l).toLowerCase() === lineFilter
        );
        if (!servesLine) return false;
      }
      const sev = getStatusSeverity(st.status);
      if (statusFilter === "disrupted" && (sev === "good" || sev === "grey")) return false;
      if (statusFilter === "good" && sev !== "good") return false;
      return true;
    });

    return {
      totalStationsInDataset: dataset.stations.length,
      totalMatched: matched.length,
      returned: Math.min(limit, matched.length),
      stations: matched.slice(0, limit).map((st) => ({
        name: st.name,
        lat: st.lat,
        lon: st.lon,
        lines: (st.lines || []).map((l) => normalizeLineName(l)),
        status: st.status,
        severity: st.severity,
        reason: st.reason || "",
      })),
    };
  }

  return { error: `Unknown tool: ${toolName}` };
}
