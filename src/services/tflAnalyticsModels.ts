import {
  getStatusSeverity,
  STANDARD_LINES,
  type ServerDisruptionItem,
  type ServerStatusSnapshot,
} from '../../tflServerAnalytics.ts';

const WEEKDAYS_ORDER = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

export interface LineWeekdayHourSlot {
  line: string;
  weekday: string;
  hourLondon: number;
  hourLabel: string;
  totalChecks: number;
  disruptedChecks: number;
  disruptionPct: number;
  severeChecks: number;
  severePct: number;
  relativeRiskMultiplier: number;
}

export interface WeekdayHourCell {
  weekday: string;
  hourLondon: number;
  totalChecks: number;
  disruptedChecks: number;
  disruptionPct: number;
}

export interface DailyDurationTrendPoint {
  dateLondon: string;
  resolvedCount: number;
  avgDurationMinutes: number | null;
  medianDurationMinutes: number | null;
  disruptionPct: number;
}

export interface LeadInsightReport {
  headline: string;
  summary: string;
  networkDisruptionPct: number;
  topSlot: LineWeekdayHourSlot | null;
  topSlots: LineWeekdayHourSlot[];
  worstLineOverall: {
    line: string;
    totalChecks: number;
    disruptedChecks: number;
    disruptionPct: number;
    goodPct: number;
  } | null;
  durationFinding: {
    resolvedCount: number;
    meanMinutes: number | null;
    medianMinutes: number | null;
    p90Minutes: number | null;
    earlyHalfMeanMinutes: number | null;
    lateHalfMeanMinutes: number | null;
    trendDirection: 'longer' | 'shorter' | 'stable' | 'insufficient';
    dailyTrend: DailyDurationTrendPoint[];
  };
  weekdayHourHeatmap: WeekdayHourCell[];
}

function medianOf(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
}

function percentileOf(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

export function computeLeadInsightReport(
  snapshots: ServerStatusSnapshot[],
  disruptions: ServerDisruptionItem[]
): LeadInsightReport {
  let networkTotal = 0;
  let networkDisrupted = 0;

  const lineMap = new Map<string, { total: number; disrupted: number }>();
  const slotMap = new Map<
    string,
    { line: string; weekday: string; hourLondon: number; total: number; disrupted: number; severe: number }
  >();
  const whMap = new Map<
    string,
    { weekday: string; hourLondon: number; total: number; disrupted: number }
  >();
  const daySnapMap = new Map<string, { total: number; disrupted: number }>();

  for (const s of snapshots) {
    for (const [line, status] of Object.entries(s.statuses)) {
      const sev = getStatusSeverity(status);
      if (sev === 'grey') continue;
      const isDisrupted = sev !== 'good';
      const isSevere = sev === 'severe';

      networkTotal++;
      if (isDisrupted) networkDisrupted++;

      const lm = lineMap.get(line) || { total: 0, disrupted: 0 };
      lm.total++;
      if (isDisrupted) lm.disrupted++;
      lineMap.set(line, lm);

      const slotKey = `${line}|${s.weekday}|${s.hourLondon}`;
      let slot = slotMap.get(slotKey);
      if (!slot) {
        slot = {
          line,
          weekday: s.weekday,
          hourLondon: s.hourLondon,
          total: 0,
          disrupted: 0,
          severe: 0,
        };
        slotMap.set(slotKey, slot);
      }
      slot.total++;
      if (isDisrupted) slot.disrupted++;
      if (isSevere) slot.severe++;

      const whKey = `${s.weekday}|${s.hourLondon}`;
      let wh = whMap.get(whKey);
      if (!wh) {
        wh = { weekday: s.weekday, hourLondon: s.hourLondon, total: 0, disrupted: 0 };
        whMap.set(whKey, wh);
      }
      wh.total++;
      if (isDisrupted) wh.disrupted++;

      const ds = daySnapMap.get(s.dateLondon) || { total: 0, disrupted: 0 };
      ds.total++;
      if (isDisrupted) ds.disrupted++;
      daySnapMap.set(s.dateLondon, ds);
    }
  }

  const networkDisruptionPct =
    networkTotal > 0 ? Math.round((networkDisrupted / networkTotal) * 1000) / 10 : 0;

  const minSlotChecks = Math.min(20, Math.max(5, Math.floor(snapshots.length / 600)));

  const qualifiedSlots: LineWeekdayHourSlot[] = Array.from(slotMap.values())
    .filter((s) => s.total >= minSlotChecks && s.disrupted > 0 && s.hourLondon >= 6 && s.hourLondon <= 23)
    .map((s) => {
      const pct = Math.round((s.disrupted / s.total) * 1000) / 10;
      const sevPct = Math.round((s.severe / s.total) * 1000) / 10;
      const mult =
        networkDisruptionPct > 0 ? Math.round((pct / networkDisruptionPct) * 10) / 10 : 1;
      return {
        line: s.line,
        weekday: s.weekday,
        hourLondon: s.hourLondon,
        hourLabel: `${String(s.hourLondon).padStart(2, '0')}:00`,
        totalChecks: s.total,
        disruptedChecks: s.disrupted,
        disruptionPct: pct,
        severeChecks: s.severe,
        severePct: sevPct,
        relativeRiskMultiplier: mult,
      };
    })
    .sort(
      (a, b) =>
        b.disruptionPct - a.disruptionPct ||
        b.severeChecks - a.severeChecks ||
        b.disruptedChecks - a.disruptedChecks
    );

  const topSlot = qualifiedSlots[0] || null;

  const lineStats = Array.from(lineMap.entries())
    .filter(([ln]) => STANDARD_LINES.includes(ln))
    .map(([line, v]) => {
      const disruptionPct = v.total > 0 ? Math.round((v.disrupted / v.total) * 1000) / 10 : 0;
      return {
        line,
        totalChecks: v.total,
        disruptedChecks: v.disrupted,
        disruptionPct,
        goodPct: Math.round((100 - disruptionPct) * 10) / 10,
      };
    })
    .sort((a, b) => b.disruptionPct - a.disruptionPct);

  const worstLineOverall = lineStats[0] || null;

  // Duration trend across resolved disruption transitions
  const resolved = disruptions
    .filter((d) => d.event === 'resolved' && typeof d.durationMinutes === 'number' && d.durationMinutes > 0)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const allDurs = resolved.map((d) => d.durationMinutes as number).sort((a, b) => a - b);
  const meanMinutes =
    allDurs.length > 0
      ? Math.round((allDurs.reduce((a, b) => a + b, 0) / allDurs.length) * 10) / 10
      : null;
  const medianMinutes = medianOf(allDurs);
  const p90Minutes = percentileOf(allDurs, 0.9);

  const splitIdx = Math.floor(resolved.length / 2);
  const earlySlice = resolved.slice(0, splitIdx).map((d) => d.durationMinutes as number);
  const lateSlice = resolved.slice(splitIdx).map((d) => d.durationMinutes as number);

  const earlyHalfMeanMinutes =
    earlySlice.length > 0
      ? Math.round((earlySlice.reduce((a, b) => a + b, 0) / earlySlice.length) * 10) / 10
      : null;
  const lateHalfMeanMinutes =
    lateSlice.length > 0
      ? Math.round((lateSlice.reduce((a, b) => a + b, 0) / lateSlice.length) * 10) / 10
      : null;

  let trendDirection: 'longer' | 'shorter' | 'stable' | 'insufficient' = 'insufficient';
  if (
    earlyHalfMeanMinutes !== null &&
    lateHalfMeanMinutes !== null &&
    resolved.length >= 10
  ) {
    const diffPct =
      earlyHalfMeanMinutes > 0
        ? ((lateHalfMeanMinutes - earlyHalfMeanMinutes) / earlyHalfMeanMinutes) * 100
        : 0;
    if (diffPct > 10) trendDirection = 'longer';
    else if (diffPct < -10) trendDirection = 'shorter';
    else trendDirection = 'stable';
  }

  const allDays = Array.from(daySnapMap.keys()).sort();
  const durByDay = new Map<string, number[]>();
  for (const r of resolved) {
    const arr = durByDay.get(r.dateLondon) || [];
    arr.push(r.durationMinutes as number);
    durByDay.set(r.dateLondon, arr);
  }

  const dailyTrend: DailyDurationTrendPoint[] = allDays.map((dateLondon) => {
    const ds = daySnapMap.get(dateLondon) || { total: 0, disrupted: 0 };
    const durs = (durByDay.get(dateLondon) || []).sort((a, b) => a - b);
    return {
      dateLondon,
      resolvedCount: durs.length,
      avgDurationMinutes:
        durs.length > 0 ? Math.round((durs.reduce((a, b) => a + b, 0) / durs.length) * 10) / 10 : null,
      medianDurationMinutes: medianOf(durs),
      disruptionPct: ds.total > 0 ? Math.round((ds.disrupted / ds.total) * 1000) / 10 : 0,
    };
  });

  const weekdayHourHeatmap: WeekdayHourCell[] = [];
  for (const wd of WEEKDAYS_ORDER) {
    for (let h = 0; h < 24; h++) {
      const cell = whMap.get(`${wd}|${h}`);
      weekdayHourHeatmap.push({
        weekday: wd,
        hourLondon: h,
        totalChecks: cell?.total || 0,
        disruptedChecks: cell?.disrupted || 0,
        disruptionPct:
          cell && cell.total > 0 ? Math.round((cell.disrupted / cell.total) * 1000) / 10 : 0,
      });
    }
  }

  let headline = 'Analyzing Tube telemetry for peak disruption window...';
  let summary = 'Collect more minute-level snapshots to isolate peak failure probability.';

  if (topSlot && worstLineOverall) {
    headline = `${topSlot.line} faces ${topSlot.disruptionPct}% disruption probability on ${topSlot.weekday} at ${topSlot.hourLabel} London time (${topSlot.relativeRiskMultiplier}x network avg)`;
    summary = `Across ${networkTotal.toLocaleString()} line-minute checks (${networkDisruptionPct}% network disruption rate), ${worstLineOverall.line} recorded the highest overall disruption exposure (${worstLineOverall.disruptionPct}% disrupted, ${worstLineOverall.goodPct}% Good Service). Resolved incidents averaged ${meanMinutes ?? '—'}m (median ${medianMinutes ?? '—'}m, P90 ${p90Minutes ?? '—'}m).`;
  }

  return {
    headline,
    summary,
    networkDisruptionPct,
    topSlot,
    topSlots: qualifiedSlots.slice(0, 10),
    worstLineOverall,
    durationFinding: {
      resolvedCount: resolved.length,
      meanMinutes,
      medianMinutes,
      p90Minutes,
      earlyHalfMeanMinutes,
      lateHalfMeanMinutes,
      trendDirection,
      dailyTrend,
    },
    weekdayHourHeatmap,
  };
}
