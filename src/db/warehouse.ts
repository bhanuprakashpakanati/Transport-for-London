import { desc, eq, gte, lte, and, sql } from 'drizzle-orm';
import { db, withDbRetry } from './index.ts';
import {
  disruptionCauseLabels,
  disruptionEvents,
  evalRuns,
  ingestionRuns,
  lineStatusSnapshots,
} from './schema.ts';
import {
  getStatusSeverity,
  STANDARD_LINES,
  type ServerDisruptionItem,
  type ServerStatusSnapshot,
} from '../../tflServerAnalytics.ts';
import crypto from 'crypto';

export function hashReasonText(reason: string): string {
  const normalized = reason.trim().replace(/\s+/g, ' ').toLowerCase();
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
}

export interface SnapshotDbRowInput {
  snapshotId: string;
  timestampUtc: Date;
  dateLondon: string;
  timeLondon: string;
  weekday: string;
  hourLondon: number;
  isoWeek: string;
  monthKey: string;
  quarterKey: string;
  lineName: string;
  status: string;
  severityCode: number | null;
  isGoodService: boolean;
  reason: string;
  source: string;
}

export async function upsertSnapshotsToDb(
  snapshots: ServerStatusSnapshot[],
  source: string = 'tfl_poll',
  reasonByLineSnapshot?: Map<string, string>
): Promise<number> {
  if (snapshots.length === 0) return 0;

  const rows: SnapshotDbRowInput[] = [];
  for (const snap of snapshots) {
    const tsDate = new Date(snap.timestampMs);
    for (const [lineName, status] of Object.entries(snap.statuses)) {
      const sev = getStatusSeverity(status);
      const sevCode = sev === 'good' ? 10 : sev === 'minor' ? 9 : sev === 'severe' ? 6 : 0;
      const reason = reasonByLineSnapshot?.get(`${snap.snapshotId}:${lineName}`) || '';
      rows.push({
        snapshotId: snap.snapshotId,
        timestampUtc: tsDate,
        dateLondon: snap.dateLondon,
        timeLondon: snap.timeLondon,
        weekday: snap.weekday,
        hourLondon: snap.hourLondon,
        isoWeek: snap.isoWeek,
        monthKey: snap.monthKey,
        quarterKey: snap.quarterKey,
        lineName,
        status,
        severityCode: sevCode,
        isGoodService: sev === 'good',
        reason,
        source,
      });
    }
  }

  if (rows.length === 0) return 0;

  try {
    let written = 0;
    const CHUNK = 2500;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const batch = rows.slice(i, i + CHUNK);
      const inserted = await withDbRetry(
        () =>
          db
            .insert(lineStatusSnapshots)
            .values(batch)
            .onConflictDoNothing({
              target: [lineStatusSnapshots.snapshotId, lineStatusSnapshots.lineName],
            })
            .returning({ id: lineStatusSnapshots.id }),
        'upsertSnapshotsToDb'
      );
      written += inserted.length;
    }
    return written;
  } catch (error) {
    console.error('Database snapshot upsert failed:', error);
    throw new Error('Failed to store minute-level status snapshots.', { cause: error });
  }
}

export async function upsertDisruptionsToDb(disruptions: ServerDisruptionItem[]): Promise<number> {
  if (disruptions.length === 0) return 0;

  const rows = disruptions.map((d) => {
    const reasonClean = (d.reason || d.closureText || '').trim();
    const eventKey = `${d.snapshotId}-${d.line}-${d.event}-${d.timestampMs}`;
    return {
      eventKey,
      snapshotId: d.snapshotId,
      timestampUtc: new Date(d.timestampMs),
      dateLondon: d.dateLondon,
      timeLondon: d.timeLondon,
      weekday: d.weekday,
      hourLondon: d.hourLondon,
      isoWeek: d.isoWeek,
      monthKey: d.monthKey,
      quarterKey: d.quarterKey,
      lineName: d.line,
      event: d.event,
      status: d.status,
      severityCode: d.severityCode,
      reason: reasonClean,
      reasonHash: reasonClean ? hashReasonText(reasonClean) : null,
      closureText: d.closureText || '',
      durationMinutes: d.durationMinutes,
    };
  });

  try {
    let written = 0;
    const CHUNK = 300;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const batch = rows.slice(i, i + CHUNK);
      const inserted = await withDbRetry(
        () =>
          db
            .insert(disruptionEvents)
            .values(batch)
            .onConflictDoNothing({
              target: disruptionEvents.eventKey,
            })
            .returning({ id: disruptionEvents.id }),
        'upsertDisruptionsToDb'
      );
      written += inserted.length;
    }
    return written;
  } catch (error) {
    console.error('Database disruption upsert failed:', error);
    throw new Error('Failed to store disruption transition events.', { cause: error });
  }
}

export async function recordIngestionRunToDb(input: {
  startedAt: Date;
  finishedAt: Date;
  source: string;
  status: 'ok' | 'error';
  recordsWritten: number;
  fetchMs: number;
  errorMessage?: string | null;
}) {
  try {
    await withDbRetry(
      () =>
        db.insert(ingestionRuns).values({
          startedAt: input.startedAt,
          finishedAt: input.finishedAt,
          source: input.source,
          status: input.status,
          recordsWritten: input.recordsWritten,
          fetchMs: input.fetchMs,
          errorMessage: input.errorMessage || null,
        }),
      'recordIngestionRunToDb'
    );
  } catch (error) {
    console.error('Failed to record ingestion run:', error);
  }
}

type WarehouseRollupResult = {
  totals: {
    totalLineRows: number;
    distinctSnapshots: number;
    totalDisruptionEvents: number;
    minDate: string | null;
    maxDate: string | null;
    newestTimestampUtc: string | null;
  };
  daily: Array<{
    dateLondon: string;
    lineName: string;
    totalChecks: number;
    goodChecks: number;
    disruptedChecks: number;
    goodPct: number;
  }>;
  weekly: Array<{
    isoWeek: string;
    lineName: string;
    totalChecks: number;
    goodChecks: number;
    disruptedChecks: number;
    goodPct: number;
  }>;
  hourly: Array<{
    dateLondon: string;
    hourLondon: number;
    lineName: string;
    totalChecks: number;
    goodChecks: number;
    disruptedChecks: number;
    goodPct: number;
  }>;
  recentIngestionRuns: Array<{
    id: number;
    startedAt: string;
    finishedAt: string;
    source: string;
    status: string;
    recordsWritten: number;
    fetchMs: number;
    errorMessage: string | null;
  }>;
};

let cachedDefaultRollups: { fetchedAt: number; data: WarehouseRollupResult } | null = null;
let inFlightDefaultRollups: Promise<WarehouseRollupResult> | null = null;

export async function getWarehouseRollupsFromDb(
  dateFrom?: string,
  dateTo?: string
): Promise<WarehouseRollupResult> {
  const isDefaultQuery = !dateFrom && !dateTo;
  if (isDefaultQuery) {
    if (cachedDefaultRollups && Date.now() - cachedDefaultRollups.fetchedAt < 20_000) {
      return cachedDefaultRollups.data;
    }
    if (inFlightDefaultRollups) {
      return inFlightDefaultRollups;
    }
  }

  const runFetch = async (): Promise<WarehouseRollupResult> => {
    try {
      const conditions = [];
      if (dateFrom) conditions.push(gte(lineStatusSnapshots.dateLondon, dateFrom));
      if (dateTo) conditions.push(lte(lineStatusSnapshots.dateLondon, dateTo));
      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const dailyRows = await withDbRetry(
        () =>
          db
            .select({
              dateLondon: lineStatusSnapshots.dateLondon,
              lineName: lineStatusSnapshots.lineName,
              totalChecks: sql<number>`count(*)::int`,
              goodChecks: sql<number>`sum(case when ${lineStatusSnapshots.isGoodService} then 1 else 0 end)::int`,
              disruptedChecks: sql<number>`sum(case when not ${lineStatusSnapshots.isGoodService} then 1 else 0 end)::int`,
            })
            .from(lineStatusSnapshots)
            .where(whereClause)
            .groupBy(lineStatusSnapshots.dateLondon, lineStatusSnapshots.lineName)
            .orderBy(desc(lineStatusSnapshots.dateLondon), lineStatusSnapshots.lineName),
        'warehouse daily rollup'
      );

      const weeklyRows = await withDbRetry(
        () =>
          db
            .select({
              isoWeek: lineStatusSnapshots.isoWeek,
              lineName: lineStatusSnapshots.lineName,
              totalChecks: sql<number>`count(*)::int`,
              goodChecks: sql<number>`sum(case when ${lineStatusSnapshots.isGoodService} then 1 else 0 end)::int`,
              disruptedChecks: sql<number>`sum(case when not ${lineStatusSnapshots.isGoodService} then 1 else 0 end)::int`,
            })
            .from(lineStatusSnapshots)
            .where(whereClause)
            .groupBy(lineStatusSnapshots.isoWeek, lineStatusSnapshots.lineName)
            .orderBy(desc(lineStatusSnapshots.isoWeek), lineStatusSnapshots.lineName),
        'warehouse weekly rollup'
      );

      const hourlyRows = await withDbRetry(
        () =>
          db
            .select({
              dateLondon: lineStatusSnapshots.dateLondon,
              hourLondon: lineStatusSnapshots.hourLondon,
              lineName: lineStatusSnapshots.lineName,
              totalChecks: sql<number>`count(*)::int`,
              goodChecks: sql<number>`sum(case when ${lineStatusSnapshots.isGoodService} then 1 else 0 end)::int`,
              disruptedChecks: sql<number>`sum(case when not ${lineStatusSnapshots.isGoodService} then 1 else 0 end)::int`,
            })
            .from(lineStatusSnapshots)
            .where(whereClause)
            .groupBy(
              lineStatusSnapshots.dateLondon,
              lineStatusSnapshots.hourLondon,
              lineStatusSnapshots.lineName
            )
            .orderBy(desc(lineStatusSnapshots.dateLondon), lineStatusSnapshots.hourLondon)
            .limit(1200),
        'warehouse hourly rollup'
      );

      const [totals] = await withDbRetry(
        () =>
          db
            .select({
              totalLineRows: sql<number>`count(*)::int`,
              distinctSnapshots: sql<number>`count(distinct ${lineStatusSnapshots.snapshotId})::int`,
              minDate: sql<string | null>`min(${lineStatusSnapshots.dateLondon})`,
              maxDate: sql<string | null>`max(${lineStatusSnapshots.dateLondon})`,
              newestTimestampUtc: sql<Date | null>`max(${lineStatusSnapshots.timestampUtc})`,
            })
            .from(lineStatusSnapshots),
        'warehouse totals'
      );

      const [disruptionTotals] = await withDbRetry(
        () =>
          db
            .select({
              totalEvents: sql<number>`count(*)::int`,
            })
            .from(disruptionEvents),
        'warehouse disruption totals'
      );

      const recentIngestionRuns = await withDbRetry(
        () =>
          db
            .select()
            .from(ingestionRuns)
            .orderBy(desc(ingestionRuns.startedAt))
            .limit(20),
        'warehouse ingestion runs'
      );

      const result: WarehouseRollupResult = {
        totals: {
          totalLineRows: totals?.totalLineRows || 0,
          distinctSnapshots: totals?.distinctSnapshots || 0,
          totalDisruptionEvents: disruptionTotals?.totalEvents || 0,
          minDate: totals?.minDate || null,
          maxDate: totals?.maxDate || null,
          newestTimestampUtc: totals?.newestTimestampUtc
            ? new Date(totals.newestTimestampUtc).toISOString()
            : null,
        },
        daily: dailyRows.map((r) => ({
          ...r,
          goodPct: r.totalChecks > 0 ? Math.round((r.goodChecks / r.totalChecks) * 1000) / 10 : 100,
        })),
        weekly: weeklyRows.map((r) => ({
          ...r,
          goodPct: r.totalChecks > 0 ? Math.round((r.goodChecks / r.totalChecks) * 1000) / 10 : 100,
        })),
        hourly: hourlyRows.map((r) => ({
          ...r,
          goodPct: r.totalChecks > 0 ? Math.round((r.goodChecks / r.totalChecks) * 1000) / 10 : 100,
        })),
        recentIngestionRuns: recentIngestionRuns.map((r) => ({
          id: r.id,
          startedAt: r.startedAt.toISOString(),
          finishedAt: r.finishedAt.toISOString(),
          source: r.source,
          status: r.status,
          recordsWritten: r.recordsWritten,
          fetchMs: r.fetchMs,
          errorMessage: r.errorMessage,
        })),
      };

      if (isDefaultQuery) {
        cachedDefaultRollups = { fetchedAt: Date.now(), data: result };
      }
      return result;
    } catch (error) {
      console.error('Database warehouse rollup query failed:', error);
      throw new Error('Failed to load aggregated warehouse metrics.', { cause: error });
    }
  };

  if (isDefaultQuery) {
    inFlightDefaultRollups = runFetch().finally(() => {
      inFlightDefaultRollups = null;
    });
    return inFlightDefaultRollups;
  }
  return runFetch();
}

export async function getAllCauseLabelsFromDb() {
  try {
    return await withDbRetry(
      () =>
        db
          .select()
          .from(disruptionCauseLabels)
          .orderBy(desc(disruptionCauseLabels.createdAt)),
      'getAllCauseLabelsFromDb'
    );
  } catch (error) {
    console.error('Database cause labels query failed:', error);
    throw new Error('Failed to load disruption cause classifications.', { cause: error });
  }
}

export async function upsertCauseLabelsToDb(
  items: Array<{
    reasonHash: string;
    reasonText: string;
    category: string;
    rationale: string;
    modelName: string;
  }>
) {
  if (items.length === 0) return [];
  try {
    return await withDbRetry(
      () =>
        db
          .insert(disruptionCauseLabels)
          .values(items)
          .onConflictDoNothing({ target: disruptionCauseLabels.reasonHash })
          .returning(),
      'upsertCauseLabelsToDb'
    );
  } catch (error) {
    console.error('Database cause label insert failed:', error);
    throw new Error('Failed to save disruption cause classifications.', { cause: error });
  }
}

export async function verifyCauseLabelInDb(input: {
  reasonHash: string;
  category: string;
  humanVerified: boolean;
  verifiedByUid: string;
  verifiedNote?: string;
}) {
  try {
    const rows = await withDbRetry(
      () =>
        db
          .update(disruptionCauseLabels)
          .set({
            category: input.category,
            humanVerified: input.humanVerified,
            verifiedByUid: input.verifiedByUid,
            verifiedNote: input.verifiedNote || null,
            updatedAt: new Date(),
          })
          .where(eq(disruptionCauseLabels.reasonHash, input.reasonHash))
          .returning(),
      'verifyCauseLabelInDb'
    );
    return rows[0] || null;
  } catch (error) {
    console.error('Database cause verification failed:', error);
    throw new Error('Failed to update verification status.', { cause: error });
  }
}

export async function saveEvalRunToDb(input: {
  runByUid?: string | null;
  modelName: string;
  totalQuestions: number;
  passedQuestions: number;
  accuracyPct: number;
  resultsJson: unknown;
}) {
  try {
    const rows = await withDbRetry(
      () =>
        db
          .insert(evalRuns)
          .values({
            runByUid: input.runByUid || null,
            modelName: input.modelName,
            totalQuestions: input.totalQuestions,
            passedQuestions: input.passedQuestions,
            accuracyPct: input.accuracyPct,
            resultsJson: input.resultsJson,
          })
          .returning(),
      'saveEvalRunToDb'
    );
    return rows[0];
  } catch (error) {
    console.error('Failed to save evaluation run:', error);
    throw new Error('Failed to store evaluation results.', { cause: error });
  }
}

export async function getLatestEvalRunFromDb() {
  try {
    const rows = await withDbRetry(
      () =>
        db
          .select()
          .from(evalRuns)
          .orderBy(desc(evalRuns.runAt))
          .limit(1),
      'getLatestEvalRunFromDb'
    );
    return rows[0] || null;
  } catch (error) {
    console.error('Failed to read latest evaluation run:', error);
    throw new Error('Failed to load evaluation results.', { cause: error });
  }
}

export async function getExistingSnapshotCountFromDb(): Promise<number> {
  try {
    const [row] = await withDbRetry(
      () =>
        db
          .select({ cnt: sql<number>`count(distinct ${lineStatusSnapshots.snapshotId})::int` })
          .from(lineStatusSnapshots),
      'getExistingSnapshotCountFromDb'
    );
    return row?.cnt || 0;
  } catch (error) {
    console.error('Failed to count stored snapshots:', error);
    return 0;
  }
}

export function buildWideCsvFromSnapshots(
  snapshots: ServerStatusSnapshot[],
  limit: number = 1500
): string {
  const slice = snapshots.slice(-limit);
  const header = [
    'snapshot_id',
    'timestamp_utc',
    'date_london',
    'time_london',
    'weekday',
    'hour_london',
    ...STANDARD_LINES,
  ];
  const lines = [header.join(',')];
  for (const s of slice) {
    const row = [
      s.snapshotId,
      s.timestampUtc,
      s.dateLondon,
      s.timeLondon,
      s.weekday,
      String(s.hourLondon),
      ...STANDARD_LINES.map((ln) => {
        const val = s.statuses[ln] || 'Unknown';
        return val.includes(',') ? `"${val.replace(/"/g, '""')}"` : val;
      }),
    ];
    lines.push(row.join(','));
  }
  return lines.join('\n');
}
