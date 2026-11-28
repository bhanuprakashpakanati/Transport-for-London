import type {
  DisruptionEventItem,
  HourlyReliabilityBucket,
  LinePerformanceSummary,
  StatusSheetSnapshot,
  TimeframeMode,
  TrendBucketSummary,
  TubeHistoryItem,
  TubeLineStatus,
  WeekdayReliabilityBucket,
} from '../types/tfl.ts';
import { getStatusSeverity, normalizeLineName, STANDARD_TUBE_LINES } from '../data/tflLineConfigs.ts';

const LONDON_PARTS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'long',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const WEEKDAYS_ORDER = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const METADATA_KEYS = new Set([
  'timestamp_utc',
  'timestamp_london',
  'date_london',
  'time_london',
  'weekday',
  'hour_london',
  'snapshot_id',
  'fetchedat',
  'updated',
]);

export interface LondonCalendarParts {
  timestampUtc: string;
  timestampMs: number;
  dateLondon: string; // YYYY-MM-DD
  timeLondon: string; // HH:mm:ss
  weekday: string;
  hourLondon: number;
  isoWeek: string; // YYYY-Www
  monthKey: string; // YYYY-MM
  quarterKey: string; // YYYY-Q1..Q4
  yearKey: string; // YYYY
}

function getIsoWeekKey(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayNum = date.getUTCDay() || 7; // Monday=1..Sunday=7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function extractLondonCalendarParts(rawTimestamp: unknown, fallbackDate?: unknown): LondonCalendarParts | null {
  let ms = NaN;
  let isoStr = '';

  if (typeof rawTimestamp === 'string' && rawTimestamp.trim()) {
    const trimmed = rawTimestamp.trim();
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) {
      ms = parsed;
      isoStr = new Date(parsed).toISOString();
    }
  }

  if (Number.isNaN(ms) && typeof fallbackDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(fallbackDate.trim())) {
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
    if (p.type !== 'literal') {
      map[p.type] = p.value;
    }
  }

  const yearNum = Number(map.year);
  const monthNum = Number(map.month);
  const dayNum = Number(map.day);
  const hourNum = Number(map.hour) % 24;

  const dateLondon = `${map.year}-${map.month}-${map.day}`;
  const timeLondon = `${String(hourNum).padStart(2, '0')}:${map.minute}:${map.second}`;
  const quarter = Math.floor((monthNum - 1) / 3) + 1;

  return {
    timestampUtc: isoStr,
    timestampMs: ms,
    dateLondon,
    timeLondon,
    weekday: map.weekday || 'Monday',
    hourLondon: hourNum,
    isoWeek: getIsoWeekKey(yearNum, monthNum, dayNum),
    monthKey: `${map.year}-${map.month}`,
    quarterKey: `${map.year}-Q${quarter}`,
    yearKey: map.year,
  };
}

export function normalizeStatusSheetRows(raw: unknown[]): StatusSheetSnapshot[] {
  const result: StatusSheetSnapshot[] = [];
  const seenSnapshots = new Set<string>();

  for (const row of raw) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const cal = extractLondonCalendarParts(rec.timestamp_utc || rec.fetchedAt || rec.updated, rec.date_london);
    if (!cal) continue;

    const statuses: Record<string, string> = {};
    for (const [key, val] of Object.entries(rec)) {
      if (METADATA_KEYS.has(key.toLowerCase())) continue;
      if (typeof val !== 'string' || !val.trim()) continue;
      const cleanLine = normalizeLineName(key);
      statuses[cleanLine] = val.trim();
    }

    if (Object.keys(statuses).length === 0) continue;

    const snapshotId = String(rec.snapshot_id || `${cal.timestampMs}`).trim();
    const dedupKey = `${snapshotId}_${cal.timestampMs}`;
    if (seenSnapshots.has(dedupKey)) continue;
    seenSnapshots.add(dedupKey);

    result.push({
      snapshotId,
      ...cal,
      statuses,
    });
  }

  return result.sort((a, b) => a.timestampMs - b.timestampMs);
}

export function normalizeDisruptionRows(raw: unknown[]): DisruptionEventItem[] {
  const items: DisruptionEventItem[] = [];

  raw.forEach((row, idx) => {
    if (!row || typeof row !== 'object') return;
    const rec = row as Record<string, unknown>;
    const cal = extractLondonCalendarParts(rec.timestamp_utc || rec.fetchedAt || rec.updated, rec.date_london);
    if (!cal) return;

    const rawLine = String(rec.line || rec.line_name || rec.name || rec.line_id || '').trim();
    if (!rawLine) return;
    const line = normalizeLineName(rawLine);

    const snapshotId = String(rec.snapshot_id || `${cal.timestampMs}`).trim();
    const event = String(rec.event || 'changed').trim().toLowerCase();
    const status = String(rec.status || 'Unknown').trim();
    const sevNum = rec.severity_code !== undefined && rec.severity_code !== '' ? Number(rec.severity_code) : null;
    const reason = String(rec.reason || '').trim();
    const disruptionDescription = String(rec.disruption_description || reason || '').trim();
    const closureText = String(rec.closure_text || '').trim();
    const disruptionCategory = String(rec.disruption_category || '').trim();
    const statusSinceRaw = String(rec.status_since_utc || '').trim();
    const statusSinceUtc = statusSinceRaw.startsWith('2000-') || statusSinceRaw.startsWith('2001-') || statusSinceRaw.startsWith('0001-')
      ? ''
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

  // Sort chronologically and compute started/changed -> resolved incident durations per line
  items.sort((a, b) => a.timestampMs - b.timestampMs);
  const activeIncidentStartByLine = new Map<string, number>();

  for (const item of items) {
    if (item.event === 'started') {
      if (!activeIncidentStartByLine.has(item.line)) {
        activeIncidentStartByLine.set(item.line, item.timestampMs);
      }
    } else if (item.event === 'changed') {
      if (!activeIncidentStartByLine.has(item.line)) {
        activeIncidentStartByLine.set(item.line, item.timestampMs);
      }
    } else if (item.event === 'resolved') {
      const startMs = activeIncidentStartByLine.get(item.line);
      if (startMs !== undefined && item.timestampMs >= startMs) {
        item.durationMinutes = Math.max(1, Math.round((item.timestampMs - startMs) / 60000));
        activeIncidentStartByLine.delete(item.line);
      }
    }
  }

  return items;
}

/**
 * Fallback helper: converts narrow TubeHistoryItem[] (such as sample history or ?history=7)
 * into StatusSheetSnapshot[] so all multi-timeframe analytics also work seamlessly offline/in demo mode.
 */
export function convertHistoryItemsToStatusSnapshots(items: TubeHistoryItem[]): StatusSheetSnapshot[] {
  const grouped = new Map<string, StatusSheetSnapshot>();

  for (const item of items) {
    const cal = extractLondonCalendarParts(item.timestamp, item.date);
    if (!cal) continue;
    const line = normalizeLineName(item.line || '');
    if (!line) continue;

    const key = item.snapshotId || cal.timestampUtc;
    let existing = grouped.get(key);
    if (!existing) {
      existing = {
        snapshotId: key,
        ...cal,
        statuses: {},
      };
      grouped.set(key, existing);
    }
    existing.statuses[line] = item.status || 'Unknown';
  }

  return Array.from(grouped.values()).sort((a, b) => a.timestampMs - b.timestampMs);
}

/**
 * Parse a single CSV line safely respecting quoted commas.
 */
function parseCsvRow(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Parses an exported CSV matching any of:
 * 1) Attached Transport_for_London_History_Sheet format (record_id,timestamp_utc,...,line_name,status,severity_code,...)
 * 2) Status sheet CSV export (timestamp_utc,...,Bakerloo,Central,...)
 * 3) Disruptions sheet CSV export (timestamp_utc,...,line,event,status,severity_code,reason,...)
 */
export function parseSheetCsvText(csvText: string): {
  snapshots: StatusSheetSnapshot[];
  disruptions: DisruptionEventItem[];
  rowCount: number;
} {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    return { snapshots: [], disruptions: [], rowCount: 0 };
  }

  const headers = parseCsvRow(lines[0]).map((h) => h.trim());
  const headerLower = headers.map((h) => h.toLowerCase());

  const records: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvRow(lines[i]);
    if (values.length === 0) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = values[idx] ?? '';
    });
    records.push(obj);
  }

  // Case A: Wide Status CSV (has Bakerloo/Central columns and no line_name/line column)
  if (
    headerLower.includes('bakerloo') &&
    !headerLower.includes('line_name') &&
    !headerLower.includes('line')
  ) {
    const snapshots = normalizeStatusSheetRows(records);
    return { snapshots, disruptions: [], rowCount: records.length };
  }

  // Case B: Disruptions CSV (has 'event' and 'line')
  if (headerLower.includes('event') && headerLower.includes('line')) {
    const disruptions = normalizeDisruptionRows(records);
    return { snapshots: [], disruptions, rowCount: records.length };
  }

  // Case C: Long History CSV (like attached Transport_for_London_History_Sheet_c3818e78)
  // Contains record_id, timestamp_utc, line_name/line_id, status, severity_code, reason, disruption_category, disruption_description, closure_text, snapshot_id
  const snapshotMap = new Map<string, StatusSheetSnapshot>();
  const syntheticDisruptions: DisruptionEventItem[] = [];
  const lastStatusByLine = new Map<string, string>();

  // Process chronologically
  const sortedRecs = [...records].sort((a, b) => {
    const ta = Date.parse(a.timestamp_utc || a.timestamp_london || '');
    const tb = Date.parse(b.timestamp_utc || b.timestamp_london || '');
    return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
  });

  sortedRecs.forEach((rec, idx) => {
    const cal = extractLondonCalendarParts(rec.timestamp_utc || rec.timestamp_london, rec.date_london);
    if (!cal) return;
    const lineName = normalizeLineName(rec.line_name || rec.line || rec.line_id || '');
    if (!lineName) return;

    const status = (rec.status || 'Unknown').trim();
    const snapId = (rec.snapshot_id || cal.timestampUtc).trim();
    let snap = snapshotMap.get(snapId);
    if (!snap) {
      snap = {
        snapshotId: snapId,
        ...cal,
        statuses: {},
      };
      snapshotMap.set(snapId, snap);
    }
    snap.statuses[lineName] = status;

    // Detect transitions into/out of disruptions so the Disruptions log works from raw long CSV too
    const prevStatus = lastStatusByLine.get(lineName);
    const isGood = getStatusSeverity(status) === 'good';
    const wasGood = prevStatus ? getStatusSeverity(prevStatus) === 'good' : true;

    let derivedEvent: 'started' | 'changed' | 'resolved' | null = null;
    if (!isGood && (prevStatus === undefined || wasGood)) {
      derivedEvent = 'started';
    } else if (!isGood && prevStatus !== status) {
      derivedEvent = 'changed';
    } else if (isGood && prevStatus !== undefined && !wasGood) {
      derivedEvent = 'resolved';
    }

    if (derivedEvent) {
      const sevCode = rec.severity_code ? Number(rec.severity_code) : null;
      syntheticDisruptions.push({
        id: `csv-${snapId}-${lineName}-${idx}`,
        snapshotId: snapId,
        ...cal,
        line: lineName,
        event: derivedEvent,
        status,
        severityCode: sevCode !== null && !Number.isNaN(sevCode) ? sevCode : null,
        reason: (rec.reason || rec.disruption_description || '').trim(),
        disruptionCategory: (rec.disruption_category || '').trim(),
        disruptionDescription: (rec.disruption_description || rec.reason || '').trim(),
        closureText: (rec.closure_text || '').trim(),
        statusSinceUtc: (rec.status_since_utc || '').trim(),
        durationMinutes: null,
      });
    }
    lastStatusByLine.set(lineName, status);
  });

  return {
    snapshots: Array.from(snapshotMap.values()).sort((a, b) => a.timestampMs - b.timestampMs),
    disruptions: normalizeDisruptionRows(
      syntheticDisruptions.map((d) => ({
        timestamp_utc: d.timestampUtc,
        line: d.line,
        event: d.event,
        status: d.status,
        severity_code: d.severityCode ?? '',
        reason: d.reason,
        disruption_category: d.disruptionCategory,
        disruption_description: d.disruptionDescription,
        closure_text: d.closureText,
        status_since_utc: d.statusSinceUtc,
        snapshot_id: d.snapshotId,
      }))
    ),
    rowCount: records.length,
  };
}

export interface AvailablePeriods {
  days: string[]; // sorted desc YYYY-MM-DD
  weeks: string[]; // sorted desc YYYY-Www
  months: string[]; // sorted desc YYYY-MM
  quarters: string[]; // sorted desc YYYY-Q#
  years: string[]; // sorted desc YYYY
  lines: string[];
}

export function extractAvailablePeriods(
  snapshots: StatusSheetSnapshot[],
  disruptions: DisruptionEventItem[]
): AvailablePeriods {
  const days = new Set<string>();
  const weeks = new Set<string>();
  const months = new Set<string>();
  const quarters = new Set<string>();
  const years = new Set<string>();
  const linesSet = new Set<string>(STANDARD_TUBE_LINES);

  for (const s of snapshots) {
    days.add(s.dateLondon);
    weeks.add(s.isoWeek);
    months.add(s.monthKey);
    quarters.add(s.quarterKey);
    years.add(s.yearKey);
    Object.keys(s.statuses).forEach((l) => linesSet.add(l));
  }

  for (const d of disruptions) {
    days.add(d.dateLondon);
    weeks.add(d.isoWeek);
    months.add(d.monthKey);
    quarters.add(d.quarterKey);
    years.add(d.yearKey);
    linesSet.add(d.line);
  }

  const desc = (a: string, b: string) => b.localeCompare(a);
  return {
    days: Array.from(days).sort(desc),
    weeks: Array.from(weeks).sort(desc),
    months: Array.from(months).sort(desc),
    quarters: Array.from(quarters).sort(desc),
    years: Array.from(years).sort(desc),
    lines: Array.from(linesSet).sort((a, b) => a.localeCompare(b)),
  };
}

export interface TimeframeSelection {
  mode: TimeframeMode;
  day: string;
  week: string;
  month: string;
  quarter: string;
  year: string;
  customStart: string;
  customEnd: string;
}

export function matchesTimeframe(
  cal: Pick<LondonCalendarParts, 'dateLondon' | 'isoWeek' | 'monthKey' | 'quarterKey' | 'yearKey'>,
  sel: TimeframeSelection
): boolean {
  switch (sel.mode) {
    case 'day':
      return sel.day ? cal.dateLondon === sel.day : true;
    case 'week':
      return sel.week ? cal.isoWeek === sel.week : true;
    case 'month':
      return sel.month ? cal.monthKey === sel.month : true;
    case 'quarter':
      return sel.quarter ? cal.quarterKey === sel.quarter : true;
    case 'year':
      return sel.year ? cal.yearKey === sel.year : true;
    case 'custom': {
      if (sel.customStart && cal.dateLondon < sel.customStart) return false;
      if (sel.customEnd && cal.dateLondon > sel.customEnd) return false;
      return true;
    }
    default:
      return true;
  }
}

export function formatPeriodDisplayLabel(sel: TimeframeSelection): string {
  switch (sel.mode) {
    case 'day': {
      if (!sel.day) return 'Selected Day';
      const [y, m, d] = sel.day.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }
    case 'week': {
      if (!sel.week) return 'Selected Week';
      const [yearStr, weekPart] = sel.week.split('-W');
      return `Week ${weekPart}, ${yearStr} (${getIsoWeekDateRangeLabel(sel.week)})`;
    }
    case 'month': {
      if (!sel.month) return 'Selected Month';
      const [y, m] = sel.month.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, 1));
      return dt.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    }
    case 'quarter':
      return sel.quarter ? sel.quarter.replace('-', ' · ') : 'Selected Quarter';
    case 'year':
      return sel.year ? `Year ${sel.year}` : 'Selected Year';
    case 'custom':
      if (sel.customStart && sel.customEnd) {
        return `${sel.customStart} → ${sel.customEnd}`;
      }
      if (sel.customStart) return `From ${sel.customStart}`;
      if (sel.customEnd) return `Up to ${sel.customEnd}`;
      return 'Custom Date Range';
  }
}

export function getIsoWeekDateRangeLabel(isoWeek: string): string {
  const match = /^(\d{4})-W(\d{2})$/.exec(isoWeek);
  if (!match) return isoWeek;
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(jan4);
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));
  const monday = new Date(week1Monday);
  monday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);

  const fmt = (d: Date) =>
    d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${fmt(monday)} – ${fmt(sunday)}`;
}

/**
 * Matches each Status snapshot cell with its nearest active disruption reason from the Disruptions sheet.
 */
export function buildLineTimelineSnapshots(
  snapshots: StatusSheetSnapshot[],
  disruptions: DisruptionEventItem[],
  line: string
): TubeHistoryItem[] {
  const disruptionBySnapshotId = new Map<string, DisruptionEventItem>();
  const lineDisruptions = disruptions
    .filter((d) => d.line === line)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  for (const d of lineDisruptions) {
    disruptionBySnapshotId.set(d.snapshotId, d);
  }

  let disruptionPointer = 0;
  let lastActiveReason = '';
  let lastCategory = '';
  let lastClosure = '';
  let lastSeverityCode: number | undefined;

  return snapshots
    .filter((s) => s.statuses[line] !== undefined)
    .map((s) => {
      const status = s.statuses[line] || 'Unknown';
      const sev = getStatusSeverity(status);

      while (
        disruptionPointer < lineDisruptions.length &&
        lineDisruptions[disruptionPointer].timestampMs <= s.timestampMs
      ) {
        const evt = lineDisruptions[disruptionPointer];
        if (evt.event === 'resolved' || getStatusSeverity(evt.status) === 'good') {
          lastActiveReason = '';
          lastCategory = '';
          lastClosure = '';
          lastSeverityCode = undefined;
        } else {
          lastActiveReason = evt.reason || evt.disruptionDescription || '';
          lastCategory = evt.disruptionCategory || '';
          lastClosure = evt.closureText || '';
          lastSeverityCode = evt.severityCode ?? undefined;
        }
        disruptionPointer++;
      }

      const exact = disruptionBySnapshotId.get(s.snapshotId);
      const reason =
        sev === 'good'
          ? ''
          : exact?.reason || exact?.disruptionDescription || lastActiveReason || `${line}: ${status}`;

      return {
        timestamp: s.timestampUtc,
        date: s.dateLondon,
        line,
        status,
        reason,
        severityCode: exact?.severityCode ?? lastSeverityCode,
        disruptionCategory: exact?.disruptionCategory || lastCategory,
        closureText: exact?.closureText || lastClosure,
        snapshotId: s.snapshotId,
      };
    });
}

export function computeLinePerformanceSummaries(
  snapshots: StatusSheetSnapshot[],
  disruptions: DisruptionEventItem[],
  allLines: string[]
): LinePerformanceSummary[] {
  const disruptionsByLine = new Map<string, DisruptionEventItem[]>();
  for (const d of disruptions) {
    if (!disruptionsByLine.has(d.line)) {
      disruptionsByLine.set(d.line, []);
    }
    disruptionsByLine.get(d.line)!.push(d);
  }

  const linesToAnalyze = new Set<string>(allLines);
  snapshots.forEach((s) => Object.keys(s.statuses).forEach((l) => linesToAnalyze.add(l)));
  disruptions.forEach((d) => linesToAnalyze.add(d.line));

  const summaries: LinePerformanceSummary[] = [];

  for (const line of linesToAnalyze) {
    let totalSnapshots = 0;
    let goodCount = 0;
    let minorCount = 0;
    let severeCount = 0;
    let greyCount = 0;
    const nonGoodCounts = new Map<string, number>();

    for (const snap of snapshots) {
      const status = snap.statuses[line];
      if (!status) continue;
      totalSnapshots++;
      const sev = getStatusSeverity(status);
      if (sev === 'good') goodCount++;
      else if (sev === 'minor') minorCount++;
      else if (sev === 'severe') severeCount++;
      else greyCount++;

      if (sev !== 'good' && sev !== 'grey') {
        const cleanStatus = status.trim();
        nonGoodCounts.set(cleanStatus, (nonGoodCounts.get(cleanStatus) || 0) + 1);
      }
    }

    let mostCommonNonGoodStatus: string | null = null;
    let mostCommonNonGoodCount = 0;
    nonGoodCounts.forEach((cnt, st) => {
      if (cnt > mostCommonNonGoodCount) {
        mostCommonNonGoodCount = cnt;
        mostCommonNonGoodStatus = st;
      }
    });

    const lineEvents = disruptionsByLine.get(line) || [];
    const startedEventsCount = lineEvents.filter((e) => e.event === 'started').length;
    const resolvedEvents = lineEvents.filter(
      (e) => e.event === 'resolved' && typeof e.durationMinutes === 'number'
    );
    const avgIncidentMinutes =
      resolvedEvents.length > 0
        ? Math.round(
            resolvedEvents.reduce((sum, e) => sum + (e.durationMinutes || 0), 0) /
              resolvedEvents.length
          )
        : null;

    const latestDisruption = [...lineEvents]
      .reverse()
      .find((e) => e.reason && e.event !== 'resolved');

    // Skip lines that had zero snapshots and zero disruption events in this range
    if (totalSnapshots === 0 && lineEvents.length === 0) continue;

    summaries.push({
      line,
      totalSnapshots,
      goodCount,
      minorCount,
      severeCount,
      greyCount,
      goodPercentage: totalSnapshots > 0 ? Math.round((goodCount / totalSnapshots) * 1000) / 10 : 100,
      minorPercentage: totalSnapshots > 0 ? Math.round((minorCount / totalSnapshots) * 1000) / 10 : 0,
      severePercentage: totalSnapshots > 0 ? Math.round((severeCount / totalSnapshots) * 1000) / 10 : 0,
      mostCommonNonGoodStatus,
      mostCommonNonGoodCount,
      disruptionEventsCount: lineEvents.length,
      startedEventsCount,
      resolvedEventsCount: resolvedEvents.length,
      avgIncidentMinutes,
      latestReason: latestDisruption?.reason || '',
    });
  }

  return summaries.sort((a, b) => {
    if (a.goodPercentage !== b.goodPercentage) {
      return a.goodPercentage - b.goodPercentage; // Worst performing lines first
    }
    return a.line.localeCompare(b.line);
  });
}

export function computeTrendBuckets(
  snapshots: StatusSheetSnapshot[],
  disruptions: DisruptionEventItem[],
  mode: TimeframeMode,
  selectedLine: string // 'all' or specific line name
): TrendBucketSummary[] {
  const useMonthlyBuckets = mode === 'year';
  const useHourlyBuckets = mode === 'day';

  const bucketMap = new Map<
    string,
    {
      label: string;
      subLabel?: string;
      total: number;
      good: number;
      minor: number;
      severe: number;
      disruptions: number;
    }
  >();

  const ensureBucket = (key: string, label: string, subLabel?: string) => {
    let b = bucketMap.get(key);
    if (!b) {
      b = { label, subLabel, total: 0, good: 0, minor: 0, severe: 0, disruptions: 0 };
      bucketMap.set(key, b);
    }
    return b;
  };

  for (const snap of snapshots) {
    let key = snap.dateLondon;
    let label = snap.dateLondon.slice(5);
    let subLabel: string | undefined = snap.weekday.slice(0, 3);

    if (useHourlyBuckets) {
      key = String(snap.hourLondon).padStart(2, '0');
      label = `${key}:00`;
      subLabel = snap.dateLondon;
    } else if (useMonthlyBuckets) {
      key = snap.monthKey;
      const [y, m] = snap.monthKey.split('-').map(Number);
      label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', {
        month: 'short',
        timeZone: 'UTC',
      });
      subLabel = String(y);
    } else {
      const [y, m, d] = snap.dateLondon.split('-').map(Number);
      label = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      });
    }

    const bucket = ensureBucket(key, label, subLabel);
    const entries =
      selectedLine === 'all'
        ? Object.values(snap.statuses)
        : snap.statuses[selectedLine]
        ? [snap.statuses[selectedLine]]
        : [];

    for (const status of entries) {
      const sev = getStatusSeverity(status);
      bucket.total++;
      if (sev === 'good') bucket.good++;
      else if (sev === 'minor') bucket.minor++;
      else if (sev === 'severe') bucket.severe++;
    }
  }

  for (const d of disruptions) {
    if (selectedLine !== 'all' && d.line !== selectedLine) continue;
    if (d.event === 'resolved') continue;

    let key = d.dateLondon;
    let label = d.dateLondon.slice(5);
    if (useHourlyBuckets) {
      key = String(d.hourLondon).padStart(2, '0');
      label = `${key}:00`;
    } else if (useMonthlyBuckets) {
      key = d.monthKey;
      const [y, m] = d.monthKey.split('-').map(Number);
      label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', {
        month: 'short',
        timeZone: 'UTC',
      });
    }

    const bucket = ensureBucket(key, label);
    bucket.disruptions++;
  }

  return Array.from(bucketMap.entries())
    .sort(([ka], [kb]) => ka.localeCompare(kb))
    .map(([key, b]) => ({
      key,
      label: b.label,
      subLabel: b.subLabel,
      totalSnapshots: b.total,
      goodCount: b.good,
      minorCount: b.minor,
      severeCount: b.severe,
      goodPercentage: b.total > 0 ? Math.round((b.good / b.total) * 1000) / 10 : 100,
      minorPercentage: b.total > 0 ? Math.round((b.minor / b.total) * 1000) / 10 : 0,
      severePercentage: b.total > 0 ? Math.round((b.severe / b.total) * 1000) / 10 : 0,
      disruptionCount: b.disruptions,
    }));
}

export function computeHourlyProfile(
  snapshots: StatusSheetSnapshot[],
  selectedLine: string
): HourlyReliabilityBucket[] {
  const buckets: HourlyReliabilityBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    total: 0,
    good: 0,
    minor: 0,
    severe: 0,
    goodPercentage: 100,
  }));

  for (const snap of snapshots) {
    const b = buckets[snap.hourLondon];
    if (!b) continue;

    const entries =
      selectedLine === 'all'
        ? Object.values(snap.statuses)
        : snap.statuses[selectedLine]
        ? [snap.statuses[selectedLine]]
        : [];

    for (const status of entries) {
      const sev = getStatusSeverity(status);
      b.total++;
      if (sev === 'good') b.good++;
      else if (sev === 'minor') b.minor++;
      else if (sev === 'severe') b.severe++;
    }
  }

  return buckets
    .filter((b) => b.total > 0)
    .map((b) => ({
      ...b,
      goodPercentage: b.total > 0 ? Math.round((b.good / b.total) * 1000) / 10 : 100,
    }));
}

export function computeWeekdayProfile(
  snapshots: StatusSheetSnapshot[],
  disruptions: DisruptionEventItem[],
  selectedLine: string
): WeekdayReliabilityBucket[] {
  const map = new Map<string, { total: number; good: number; disruptions: number }>();
  WEEKDAYS_ORDER.forEach((w) => map.set(w, { total: 0, good: 0, disruptions: 0 }));

  for (const snap of snapshots) {
    const b = map.get(snap.weekday);
    if (!b) continue;
    const entries =
      selectedLine === 'all'
        ? Object.values(snap.statuses)
        : snap.statuses[selectedLine]
        ? [snap.statuses[selectedLine]]
        : [];

    for (const status of entries) {
      b.total++;
      if (getStatusSeverity(status) === 'good') b.good++;
    }
  }

  for (const d of disruptions) {
    if (selectedLine !== 'all' && d.line !== selectedLine) continue;
    if (d.event === 'resolved') continue;
    const b = map.get(d.weekday);
    if (b) b.disruptions++;
  }

  return WEEKDAYS_ORDER.map((w) => {
    const b = map.get(w)!;
    return {
      weekday: w,
      shortLabel: w.slice(0, 3),
      total: b.total,
      good: b.good,
      goodPercentage: b.total > 0 ? Math.round((b.good / b.total) * 100) : 0,
      disruptionCount: b.disruptions,
    };
  }).filter((b) => b.total > 0 || b.disruptionCount > 0);
}

export interface PeriodLineMetric {
  goodPercentage: number;
  minorPercentage: number;
  severePercentage: number;
  totalSnapshots: number;
  disruptionEventsCount: number;
  startedEventsCount: number;
  avgIncidentMinutes: number | null;
}

export interface PeriodTelemetryResult {
  lines: TubeLineStatus[];
  periodLabel: string;
  hasData: boolean;
  snapshotCount: number;
  disruptionCount: number;
  disruptionStartedCount: number;
  latestSnapshotUtc: string | null;
  lineMetrics: Record<string, PeriodLineMetric>;
}

/**
 * Projects a selected historical timeframe (exact day, week, month, quarter, year, custom range)
 * onto canonical TubeLineStatus[] objects so Live Status, Line Cards, Leaflet Street Map,
 * and 3D Cutaway Diagram automatically display telemetry for that exact period.
 */
export function buildPeriodLineStatuses(
  snapshots: StatusSheetSnapshot[],
  disruptions: DisruptionEventItem[],
  selection: TimeframeSelection,
  allLines: readonly string[] = STANDARD_TUBE_LINES
): PeriodTelemetryResult {
  const periodSnapshots = snapshots.filter((s) => matchesTimeframe(s, selection));
  const periodDisruptions = disruptions.filter((d) => matchesTimeframe(d, selection));
  const periodLabel = formatPeriodDisplayLabel(selection);

  const summaries = computeLinePerformanceSummaries(
    periodSnapshots,
    periodDisruptions,
    [...allLines]
  );
  const summaryMap = new Map<string, LinePerformanceSummary>();
  summaries.forEach((s) => summaryMap.set(normalizeLineName(s.line), s));

  // Track latest snapshot timestamp & severe/non-good status occurrences per line
  const latestLineSnapshotUtc = new Map<string, string>();
  const severeStatusCountsByLine = new Map<string, Map<string, number>>();
  const minorStatusCountsByLine = new Map<string, Map<string, number>>();
  let latestOverallMs = -1;
  let latestOverallUtc: string | null = null;

  for (const snap of periodSnapshots) {
    if (snap.timestampMs > latestOverallMs) {
      latestOverallMs = snap.timestampMs;
      latestOverallUtc = snap.timestampUtc;
    }
    for (const [rawLine, rawStatus] of Object.entries(snap.statuses)) {
      const normLine = normalizeLineName(rawLine);
      latestLineSnapshotUtc.set(normLine, snap.timestampUtc);
      const cleanStatus = (rawStatus || '').trim();
      const sev = getStatusSeverity(cleanStatus);
      if (sev === 'severe') {
        if (!severeStatusCountsByLine.has(normLine)) {
          severeStatusCountsByLine.set(normLine, new Map());
        }
        const m = severeStatusCountsByLine.get(normLine)!;
        m.set(cleanStatus, (m.get(cleanStatus) || 0) + 1);
      } else if (sev === 'minor') {
        if (!minorStatusCountsByLine.has(normLine)) {
          minorStatusCountsByLine.set(normLine, new Map());
        }
        const m = minorStatusCountsByLine.get(normLine)!;
        m.set(cleanStatus, (m.get(cleanStatus) || 0) + 1);
      }
    }
  }

  // Group disruption events by line to get latest fallback reason & timestamp
  const disruptionsByLine = new Map<string, DisruptionEventItem[]>();
  for (const d of periodDisruptions) {
    const normLine = normalizeLineName(d.line);
    if (d.timestampMs > latestOverallMs) {
      latestOverallMs = d.timestampMs;
      latestOverallUtc = d.timestampUtc;
    }
    if (!disruptionsByLine.has(normLine)) {
      disruptionsByLine.set(normLine, []);
    }
    disruptionsByLine.get(normLine)!.push(d);
  }

  const pickTopStatus = (map: Map<string, number> | undefined): string | null => {
    if (!map || map.size === 0) return null;
    let best = '';
    let maxCount = -1;
    map.forEach((cnt, label) => {
      if (cnt > maxCount) {
        maxCount = cnt;
        best = label;
      }
    });
    return best || null;
  };

  // Preserve canonical standard line order + any extra lines observed in data
  const orderedLines: string[] = [...allLines];
  summaries.forEach((s) => {
    const norm = normalizeLineName(s.line);
    if (!orderedLines.includes(norm)) {
      orderedLines.push(norm);
    }
  });

  const lineMetrics: Record<string, PeriodLineMetric> = {};

  const resultLines: TubeLineStatus[] = orderedLines.map((line) => {
    const summary = summaryMap.get(line);
    const lineEvents = disruptionsByLine.get(line) || [];
    const latestNonResolved = [...lineEvents]
      .reverse()
      .find((e) => e.event !== 'resolved' && getStatusSeverity(e.status) !== 'good');
    const latestLineTs =
      latestLineSnapshotUtc.get(line) ||
      (lineEvents.length > 0 ? lineEvents[lineEvents.length - 1].timestampUtc : '') ||
      '';

    if (!summary || (summary.totalSnapshots === 0 && summary.disruptionEventsCount === 0)) {
      lineMetrics[line] = {
        goodPercentage: 0,
        minorPercentage: 0,
        severePercentage: 0,
        totalSnapshots: 0,
        disruptionEventsCount: 0,
        startedEventsCount: 0,
        avgIncidentMinutes: null,
      };
      return {
        line,
        status: 'Unknown',
        reason: '',
        updated: '',
      };
    }

    lineMetrics[line] = {
      goodPercentage: summary.goodPercentage,
      minorPercentage: summary.minorPercentage,
      severePercentage: summary.severePercentage,
      totalSnapshots: summary.totalSnapshots,
      disruptionEventsCount: summary.disruptionEventsCount,
      startedEventsCount: summary.startedEventsCount,
      avgIncidentMinutes: summary.avgIncidentMinutes,
    };

    let derivedStatus = 'Good Service';
    if (summary.totalSnapshots === 0) {
      derivedStatus = latestNonResolved?.status || 'Good Service';
    } else if (summary.minorCount === 0 && summary.severeCount === 0) {
      derivedStatus = latestNonResolved ? latestNonResolved.status : 'Good Service';
    } else if (
      summary.severeCount > 0 &&
      (summary.severeCount >= summary.minorCount ||
        selection.mode === 'day' ||
        summary.severePercentage >= 5)
    ) {
      derivedStatus =
        pickTopStatus(severeStatusCountsByLine.get(line)) ||
        (summary.mostCommonNonGoodStatus &&
        getStatusSeverity(summary.mostCommonNonGoodStatus) === 'severe'
          ? summary.mostCommonNonGoodStatus
          : 'Severe Delays');
    } else {
      derivedStatus =
        pickTopStatus(minorStatusCountsByLine.get(line)) ||
        summary.mostCommonNonGoodStatus ||
        'Minor Delays';
    }

    const sev = getStatusSeverity(derivedStatus);
    let reason = '';
    if (sev !== 'good' && sev !== 'grey') {
      const parts: string[] = [
        `${periodLabel}: ${summary.goodPercentage}% Good Service across ${summary.totalSnapshots.toLocaleString()} check${summary.totalSnapshots === 1 ? '' : 's'}`,
      ];
      if (summary.startedEventsCount > 0) {
        const durPart = summary.avgIncidentMinutes ? ` (avg ${summary.avgIncidentMinutes}m)` : '';
        parts.push(
          `${summary.startedEventsCount} disruption${summary.startedEventsCount === 1 ? '' : 's'} started${durPart}`
        );
      }
      const causeText =
        summary.latestReason ||
        latestNonResolved?.reason ||
        latestNonResolved?.disruptionDescription ||
        latestNonResolved?.closureText ||
        '';
      reason = causeText ? `${parts.join(' · ')} — ${causeText}` : parts.join(' · ');
    }

    return {
      line,
      status: derivedStatus,
      reason,
      updated: latestLineTs,
    };
  });

  const startedTotal = periodDisruptions.filter((d) => d.event === 'started').length;

  return {
    lines: resultLines,
    periodLabel,
    hasData: periodSnapshots.length > 0 || periodDisruptions.length > 0,
    snapshotCount: periodSnapshots.length,
    disruptionCount: periodDisruptions.length,
    disruptionStartedCount: startedTotal,
    latestSnapshotUtc: latestOverallUtc,
    lineMetrics,
  };
}
