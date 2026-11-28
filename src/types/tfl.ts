export interface TubeLineStatus {
  line: string;
  status: string;
  reason: string;
  updated: string;
}

export type StatusSeverity = 'good' | 'minor' | 'severe' | 'grey';

export interface LineMeta {
  color: string;
  textColor: string;
  terminalRoute: string;
  zoneInfo?: string;
  openedYear?: number;
}

export interface TubeHistoryItem {
  timestamp: string;
  date: string;
  line: string;
  status: string;
  reason: string;
  severityCode?: number;
  disruptionCategory?: string;
  closureText?: string;
  snapshotId?: string;
}

export interface LineDaySummary {
  line: string;
  totalSnapshots: number;
  goodCount: number;
  goodPercentage: number;
  mostCommonNonGoodStatus: string | null;
  nonGoodCount: number;
  snapshots: TubeHistoryItem[];
}

export interface TubeStation {
  name: string;
  lat: number;
  lon: number;
  lines: string[];
  status: string;
  severity: number | string;
  reason?: string;
}

export interface TubeMapResponse {
  updated: string;
  stations: TubeStation[];
}

export type StationStatusCategory = 'green' | 'amber' | 'red' | 'grey';

// Fields from the Google Sheet "Status" page (normalized in Europe/London timezone)
export interface StatusSheetSnapshot {
  snapshotId: string;
  timestampUtc: string;
  timestampMs: number;
  dateLondon: string; // YYYY-MM-DD
  timeLondon: string; // HH:mm:ss
  weekday: string; // Monday..Sunday
  hourLondon: number; // 0..23
  isoWeek: string; // YYYY-Www
  monthKey: string; // YYYY-MM
  quarterKey: string; // YYYY-Q1..Q4
  yearKey: string; // YYYY
  statuses: Record<string, string>; // line name -> status text
}

// Fields from the Google Sheet "Disruptions" page (normalized in Europe/London timezone)
export interface DisruptionEventItem {
  id: string;
  snapshotId: string;
  timestampUtc: string;
  timestampMs: number;
  dateLondon: string; // YYYY-MM-DD
  timeLondon: string; // HH:mm:ss
  weekday: string;
  hourLondon: number;
  isoWeek: string;
  monthKey: string;
  quarterKey: string;
  yearKey: string;
  line: string;
  event: 'started' | 'changed' | 'resolved' | string;
  status: string;
  severityCode: number | null;
  reason: string;
  disruptionCategory: string;
  disruptionDescription: string;
  closureText: string;
  statusSinceUtc: string;
  durationMinutes?: number | null;
}

export type TimeframeMode = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'custom';

export interface LinePerformanceSummary {
  line: string;
  totalSnapshots: number;
  goodCount: number;
  minorCount: number;
  severeCount: number;
  greyCount: number;
  goodPercentage: number;
  minorPercentage: number;
  severePercentage: number;
  mostCommonNonGoodStatus: string | null;
  mostCommonNonGoodCount: number;
  disruptionEventsCount: number;
  startedEventsCount: number;
  resolvedEventsCount: number;
  avgIncidentMinutes: number | null;
  latestReason: string;
}

export interface TrendBucketSummary {
  key: string;
  label: string;
  subLabel?: string;
  totalSnapshots: number;
  goodCount: number;
  minorCount: number;
  severeCount: number;
  goodPercentage: number;
  minorPercentage: number;
  severePercentage: number;
  disruptionCount: number;
}

export interface HourlyReliabilityBucket {
  hour: number;
  label: string;
  total: number;
  good: number;
  minor: number;
  severe: number;
  goodPercentage: number;
}

export interface WeekdayReliabilityBucket {
  weekday: string;
  shortLabel: string;
  total: number;
  good: number;
  goodPercentage: number;
  disruptionCount: number;
}
