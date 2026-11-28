import { STANDARD_LINES, type ServerStatusSnapshot } from '../../tflServerAnalytics.ts';
import type { PollRunMemoryEntry } from './tflCollector.ts';

export interface MissingGapEvent {
  dateLondon: string;
  startTimeLondon: string;
  endTimeLondon: string;
  missingMinutes: number;
  affectedLines: string[];
}

export interface LineFreshnessMetric {
  line: string;
  observedSnapshots: number;
  missingMinutesEstimate: number;
  completenessPct: number;
  lastSeenUtc: string | null;
}

export interface DataQualityReport {
  status: 'healthy' | 'warning' | 'stale';
  newestRecordUtc: string | null;
  newestRecordAgeSeconds: number | null;
  lastSuccessfulPullUtc: string | null;
  lastSuccessfulPullAgeSeconds: number | null;
  totalPollRuns: number;
  failedPollCount: number;
  failureRatePct: number;
  avgFetchMs: number;
  totalSnapshots: number;
  totalLineMinuteRecords: number;
  recordedDaysCount: number;
  overallCompletenessPct: number;
  totalMissingMinuteGaps: number;
  largestGapMinutes: number;
  topGaps: MissingGapEvent[];
  lineCompleteness: LineFreshnessMetric[];
  recentRuns: PollRunMemoryEntry[];
}

export function computeDataQualityReport(
  snapshots: ServerStatusSnapshot[],
  ingestionInfo: {
    lastSuccessfulPullUtc: string | null;
    pollSuccessCount: number;
    pollFailureCount: number;
    recentRuns: PollRunMemoryEntry[];
  }
): DataQualityReport {
  const nowMs = Date.now();
  const sorted = [...snapshots].sort((a, b) => a.timestampMs - b.timestampMs);
  const newestSnap = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const newestRecordUtc = newestSnap?.timestampUtc || null;
  const newestRecordAgeSeconds = newestSnap
    ? Math.max(0, Math.round((nowMs - newestSnap.timestampMs) / 1000))
    : null;

  const lastPullMs = ingestionInfo.lastSuccessfulPullUtc
    ? Date.parse(ingestionInfo.lastSuccessfulPullUtc)
    : NaN;
  const lastSuccessfulPullAgeSeconds = !Number.isNaN(lastPullMs)
    ? Math.max(0, Math.round((nowMs - lastPullMs) / 1000))
    : newestRecordAgeSeconds;

  const runs = ingestionInfo.recentRuns || [];
  const totalRuns = Math.max(
    runs.length,
    ingestionInfo.pollSuccessCount + ingestionInfo.pollFailureCount
  );
  const failedPollCount = ingestionInfo.pollFailureCount;
  const failureRatePct =
    totalRuns > 0 ? Math.round((failedPollCount / totalRuns) * 1000) / 10 : 0;

  const okRuns = runs.filter((r) => r.status === 'ok' && r.fetchMs > 0);
  const avgFetchMs =
    okRuns.length > 0
      ? Math.round(okRuns.reduce((sum, r) => sum + r.fetchMs, 0) / okRuns.length)
      : 0;

  // Group snapshots by London calendar day to detect gaps (> 2 minutes between consecutive polls)
  // within each day's active observation window
  const byDay = new Map<string, ServerStatusSnapshot[]>();
  for (const s of sorted) {
    const arr = byDay.get(s.dateLondon) || [];
    arr.push(s);
    byDay.set(s.dateLondon, arr);
  }

  const gapEvents: MissingGapEvent[] = [];
  let totalExpectedMinutes = 0;
  let totalObservedMinutes = 0;
  const lineObserved = new Map<string, number>();
  const lineMissing = new Map<string, number>();
  const lineLastSeen = new Map<string, string>();

  for (const ln of STANDARD_LINES) {
    lineObserved.set(ln, 0);
    lineMissing.set(ln, 0);
  }

  for (const [day, daySnaps] of byDay.entries()) {
    if (daySnaps.length === 0) continue;
    const firstMs = daySnaps[0].timestampMs;
    const lastMs = daySnaps[daySnaps.length - 1].timestampMs;
    const spanMinutes = Math.max(1, Math.round((lastMs - firstMs) / 60000) + 1);
    totalExpectedMinutes += spanMinutes;
    totalObservedMinutes += daySnaps.length;

    for (const s of daySnaps) {
      for (const ln of STANDARD_LINES) {
        if (s.statuses[ln]) {
          lineObserved.set(ln, (lineObserved.get(ln) || 0) + 1);
          lineLastSeen.set(ln, s.timestampUtc);
        }
      }
    }

    for (let i = 1; i < daySnaps.length; i++) {
      const prev = daySnaps[i - 1];
      const curr = daySnaps[i];
      const diffMinutes = Math.round((curr.timestampMs - prev.timestampMs) / 60000);
      if (diffMinutes > 2) {
        const missed = diffMinutes - 1;
        const missingLines = STANDARD_LINES.filter((ln) => !curr.statuses[ln]);
        const affectedLines = missingLines.length > 0 ? missingLines : [...STANDARD_LINES];

        for (const ln of affectedLines) {
          lineMissing.set(ln, (lineMissing.get(ln) || 0) + missed);
        }

        gapEvents.push({
          dateLondon: day,
          startTimeLondon: prev.timeLondon.slice(0, 5),
          endTimeLondon: curr.timeLondon.slice(0, 5),
          missingMinutes: missed,
          affectedLines,
        });
      }
    }
  }

  // Also check per-snapshot missing lines (partial rows)
  for (const s of sorted) {
    for (const ln of STANDARD_LINES) {
      if (!s.statuses[ln]) {
        lineMissing.set(ln, (lineMissing.get(ln) || 0) + 1);
      }
    }
  }

  const sortedGaps = [...gapEvents].sort((a, b) => b.missingMinutes - a.missingMinutes);
  const largestGapMinutes = sortedGaps.length > 0 ? sortedGaps[0].missingMinutes : 0;

  const lineCompleteness: LineFreshnessMetric[] = STANDARD_LINES.map((ln) => {
    const obs = lineObserved.get(ln) || 0;
    const miss = lineMissing.get(ln) || 0;
    const denom = obs + miss;
    const pct = denom > 0 ? Math.round((obs / denom) * 1000) / 10 : 100;
    return {
      line: ln,
      observedSnapshots: obs,
      missingMinutesEstimate: miss,
      completenessPct: pct,
      lastSeenUtc: lineLastSeen.get(ln) || null,
    };
  });

  const overallCompletenessPct =
    totalExpectedMinutes > 0
      ? Math.min(100, Math.round((totalObservedMinutes / totalExpectedMinutes) * 1000) / 10)
      : 100;

  const totalLineMinuteRecords = sorted.reduce(
    (sum, s) => sum + Object.keys(s.statuses).length,
    0
  );

  let status: 'healthy' | 'warning' | 'stale' = 'healthy';
  if (newestRecordAgeSeconds === null || newestRecordAgeSeconds > 300) {
    status = 'stale';
  } else if (newestRecordAgeSeconds > 120 || failureRatePct > 10) {
    status = 'warning';
  }

  return {
    status,
    newestRecordUtc,
    newestRecordAgeSeconds,
    lastSuccessfulPullUtc: ingestionInfo.lastSuccessfulPullUtc || newestRecordUtc,
    lastSuccessfulPullAgeSeconds,
    totalPollRuns: totalRuns,
    failedPollCount,
    failureRatePct,
    avgFetchMs,
    totalSnapshots: sorted.length,
    totalLineMinuteRecords,
    recordedDaysCount: byDay.size,
    overallCompletenessPct,
    totalMissingMinuteGaps: gapEvents.length,
    largestGapMinutes,
    topGaps: sortedGaps.slice(0, 12),
    lineCompleteness,
    recentRuns: runs.slice(0, 12),
  };
}
