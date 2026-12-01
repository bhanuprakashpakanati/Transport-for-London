import type { PoolClient } from 'pg';
import { db, pool, withDbRetry } from '../db/index.ts';
import {
  currentLineStatus,
  evalCaseResults,
  forecastPredictions,
  tubeStations,
} from '../db/schema.ts';
import { getStatusSeverity, type ProjectDataset } from '../../tflServerAnalytics.ts';
import type { ForecastReport } from './tflForecastModel.ts';
import type { EvalBenchmarkReport } from './tflEvalSuite.ts';

export interface SqlColumnInfo {
  columnName: string;
  dataType: string;
  isNullable: boolean;
}

export interface SqlTableInfo {
  datasetId: 'tfl_warehouse' | 'tfl_analytics' | 'tfl_live';
  tableName: string;
  fullName: string;
  tableType: 'BASE TABLE' | 'VIEW';
  rowCount: number;
  description: string;
  columns: SqlColumnInfo[];
}

export interface SqlDatasetInfo {
  id: 'tfl_warehouse' | 'tfl_analytics' | 'tfl_live';
  label: string;
  title: string;
  description: string;
  tables: SqlTableInfo[];
}

export type SqlStoredValuesMap = Record<string, string[]>;

export interface SqlQueryResult {
  columns: Array<{ name: string; dataType: string }>;
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  truncated: boolean;
  executionMs: number;
  executedSql: string;
}

const TABLE_DESCRIPTIONS: Record<string, string> = {
  'tfl_warehouse.line_status_snapshots':
    'Minute-by-minute line status checks across all 11 London Underground lines.',
  'tfl_warehouse.disruption_events':
    'Disruption state transitions (started, changed, resolved) with duration & reason hashes.',
  'tfl_warehouse.disruption_cause_labels':
    'One-time Gemini-classified disruption causes and human verification flags.',
  'tfl_warehouse.ingestion_runs':
    '60-second collector polling history, latency (ms), and error tracking.',
  'tfl_warehouse.eval_runs':
    'Saved SignalBox evaluation benchmark runs with accuracy summaries and JSON details.',
  'tfl_analytics.daily_line_metrics':
    'SQL rollup view of daily Good Service % and disrupted checks per line.',
  'tfl_analytics.weekly_line_metrics':
    'SQL rollup view of ISO-week Good Service % and disrupted checks per line.',
  'tfl_analytics.hourly_line_metrics':
    'SQL rollup view of hourly Good Service % per date_london and hour_london.',
  'tfl_analytics.weekday_hour_risk':
    'Weekday x London hour disruption and severe delay probability view per line.',
  'tfl_analytics.cause_breakdown':
    'Joined cause category breakdown with event counts and mean resolved durations.',
  'tfl_live.current_line_status':
    'Current live status, severity, reasons, and closure notices for all 11 lines.',
  'tfl_live.tube_stations':
    'Station coordinates, served lines, and active disruption status across the network.',
  'tfl_live.forecast_predictions':
    'Upcoming hourly Naive Baseline vs. GBDT disruption probability predictions per line.',
  'tfl_live.eval_case_results':
    'Flattened per-question results from the SignalBox 45-question evaluation benchmark.',
};

const DATASET_META: Array<{
  id: 'tfl_warehouse' | 'tfl_analytics' | 'tfl_live';
  title: string;
  description: string;
  tables: string[];
}> = [
  {
    id: 'tfl_warehouse',
    title: 'Core Warehouse',
    description: 'Persisted Cloud SQL PostgreSQL base records & logs',
    tables: [
      'line_status_snapshots',
      'disruption_events',
      'disruption_cause_labels',
      'ingestion_runs',
      'eval_runs',
    ],
  },
  {
    id: 'tfl_analytics',
    title: 'Analytics & Rollups',
    description: 'Live PostgreSQL SQL aggregate & join views',
    tables: [
      'daily_line_metrics',
      'weekly_line_metrics',
      'hourly_line_metrics',
      'weekday_hour_risk',
      'cause_breakdown',
    ],
  },
  {
    id: 'tfl_live',
    title: 'Live Telemetry & ML',
    description: 'Current status, stations, ML forecast & eval case tables',
    tables: [
      'current_line_status',
      'tube_stations',
      'forecast_predictions',
      'eval_case_results',
    ],
  },
];

const ALL_PUBLIC_EXPLORER_TABLES = DATASET_META.flatMap((d) => d.tables);

let lastTelemetrySyncMs = 0;
let syncInFlight: Promise<void> | null = null;

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx]);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function ensureArrangedSqlDatasets(): Promise<void> {
  // Tables and analytical SQL views are provisioned cleanly in `public` via Drizzle schema.
  return;
}

export async function syncLiveAndAnalyticsTablesToDb(
  dataset: ProjectDataset,
  forecast: ForecastReport,
  latestEval: EvalBenchmarkReport | null
): Promise<void> {
  if (syncInFlight) return syncInFlight;
  const now = Date.now();
  if (now - lastTelemetrySyncMs < 45_000) return;
  lastTelemetrySyncMs = now;

  syncInFlight = (async () => {
    try {
      if (dataset.liveLines.length > 0) {
        await withDbRetry(
          () =>
            db.transaction(async (tx) => {
              await tx.delete(currentLineStatus);
              await tx
                .insert(currentLineStatus)
                .values(
                  dataset.liveLines.map((l) => ({
                    lineName: l.line,
                    status: l.status,
                    severity: getStatusSeverity(l.status),
                    reason: l.reason || '',
                    closureText: l.closureText || '',
                    updatedAtUtc: l.updated || dataset.dataTimestamp || new Date().toISOString(),
                  }))
                )
                .onConflictDoNothing();
            }),
          'sync current_line_status'
        );
      }

      if (dataset.stations.length > 0) {
        await withDbRetry(
          () =>
            db.transaction(async (tx) => {
              await tx.delete(tubeStations);
              await tx
                .insert(tubeStations)
                .values(
                  dataset.stations.map((st) => ({
                    stationName: st.name,
                    lat: Number(st.lat ?? 51.5074),
                    lon: Number(st.lon ?? -0.1278),
                    linesServed: st.lines.join(', '),
                    lineCount: st.lines.length,
                    status: st.status,
                    severity: getStatusSeverity(st.status),
                    reason: st.reason || '',
                  }))
                )
                .onConflictDoNothing();
            }),
          'sync tube_stations'
        );
      }

      if (forecast.next24hGrid.length > 0) {
        await withDbRetry(
          () =>
            db.transaction(async (tx) => {
              await tx.delete(forecastPredictions);
              await tx
                .insert(forecastPredictions)
                .values(
                  forecast.next24hGrid.map((cell) => ({
                    slotKey: `${cell.line}|${cell.weekday}|${cell.hourLondon}`,
                    lineName: cell.line,
                    weekday: cell.weekday,
                    hourLondon: cell.hourLondon,
                    hourLabel: cell.hourLabel,
                    naiveProbPct: cell.naiveProbPct,
                    gbdtProbPct: cell.gbdtProbPct,
                  }))
                )
                .onConflictDoNothing();
            }),
          'sync forecast_predictions'
        );
      }

      if (latestEval && latestEval.results.length > 0) {
        await withDbRetry(
          () =>
            db.transaction(async (tx) => {
              await tx.delete(evalCaseResults);
              await tx
                .insert(evalCaseResults)
                .values(
                  latestEval.results.map((r) => ({
                    caseId: r.id,
                    category: r.category,
                    question: r.question,
                    expectedValue: String(r.expectedValue),
                    groundTruthFormula: r.groundTruthFormula,
                    passed: Boolean(r.passed),
                    extractedMatch: r.extractedMatch || null,
                    missReason: r.missReason || null,
                    toolsCalled: (r.toolsCalled || []).join(', '),
                    latencyMs: r.latencyMs || 0,
                    runAt: latestEval.runAt ? new Date(latestEval.runAt) : new Date(),
                  }))
                )
                .onConflictDoNothing();
            }),
          'sync eval_case_results'
        );
      }
    } catch (err) {
      lastTelemetrySyncMs = 0;
      console.warn('Could not sync tfl_live tables:', err);
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

let cachedStoredValues: { fetchedAt: number; values: SqlStoredValuesMap } | null = null;

async function fetchStoredColumnValueHints(): Promise<SqlStoredValuesMap> {
  const now = Date.now();
  if (cachedStoredValues && now - cachedStoredValues.fetchedAt < 45_000) {
    return cachedStoredValues.values;
  }

  const queries: Array<{ key: string; sql: string }> = [
    {
      key: 'line_name',
      sql: `
        SELECT val FROM (
          SELECT DISTINCT line_name AS val FROM public.current_line_status WHERE line_name <> ''
          UNION
          SELECT DISTINCT line_name AS val FROM public.line_status_snapshots WHERE line_name <> ''
        ) t ORDER BY val ASC LIMIT 50
      `,
    },
    {
      key: 'status',
      sql: `
        SELECT val FROM (
          SELECT DISTINCT status AS val FROM public.current_line_status WHERE status <> ''
          UNION
          SELECT DISTINCT status AS val FROM public.line_status_snapshots WHERE status <> ''
        ) t ORDER BY val ASC LIMIT 50
      `,
    },
    {
      key: 'severity',
      sql: `SELECT DISTINCT severity AS val FROM public.current_line_status WHERE severity <> '' ORDER BY val ASC LIMIT 20`,
    },
    {
      key: 'category',
      sql: `
        SELECT val FROM (
          SELECT DISTINCT category AS val FROM public.disruption_cause_labels WHERE category <> ''
          UNION
          SELECT DISTINCT category AS val FROM public.eval_case_results WHERE category <> ''
        ) t ORDER BY val ASC LIMIT 50
      `,
    },
    {
      key: 'weekday',
      sql: `SELECT DISTINCT weekday AS val FROM public.line_status_snapshots WHERE weekday <> '' ORDER BY val ASC LIMIT 14`,
    },
    {
      key: 'event',
      sql: `SELECT DISTINCT event AS val FROM public.disruption_events WHERE event <> '' ORDER BY val ASC LIMIT 20`,
    },
    {
      key: 'date_london',
      sql: `SELECT DISTINCT date_london AS val FROM public.line_status_snapshots WHERE date_london <> '' ORDER BY val DESC LIMIT 60`,
    },
    {
      key: 'iso_week',
      sql: `SELECT DISTINCT iso_week AS val FROM public.line_status_snapshots WHERE iso_week <> '' ORDER BY val DESC LIMIT 30`,
    },
    {
      key: 'month_key',
      sql: `SELECT DISTINCT month_key AS val FROM public.line_status_snapshots WHERE month_key <> '' ORDER BY val DESC LIMIT 24`,
    },
    {
      key: 'quarter_key',
      sql: `SELECT DISTINCT quarter_key AS val FROM public.line_status_snapshots WHERE quarter_key <> '' ORDER BY val DESC LIMIT 16`,
    },
    {
      key: 'station_name',
      sql: `SELECT DISTINCT station_name AS val FROM public.tube_stations WHERE station_name <> '' ORDER BY val ASC LIMIT 300`,
    },
    {
      key: 'source',
      sql: `
        SELECT val FROM (
          SELECT DISTINCT source AS val FROM public.line_status_snapshots WHERE source <> ''
          UNION
          SELECT DISTINCT source AS val FROM public.ingestion_runs WHERE source <> ''
        ) t ORDER BY val ASC LIMIT 20
      `,
    },
  ];

  const entries = await mapWithConcurrency(queries, 3, async ({ key, sql }) => {
    try {
      const res = await withDbRetry(() => pool.query<{ val: string }>(sql), `hint ${key}`);
      return [key, res.rows.map((r) => String(r.val)).filter(Boolean)] as [string, string[]];
    } catch {
      return [key, []] as [string, string[]];
    }
  });

  const values: SqlStoredValuesMap = Object.fromEntries(entries);
  cachedStoredValues = { fetchedAt: now, values };
  return values;
}

let inFlightCatalog: Promise<{
  datasets: SqlDatasetInfo[];
  storedValues: SqlStoredValuesMap;
}> | null = null;

export async function getArrangedDatasetCatalog(): Promise<{
  datasets: SqlDatasetInfo[];
  storedValues: SqlStoredValuesMap;
}> {
  if (inFlightCatalog) return inFlightCatalog;

  inFlightCatalog = (async () => {
    const colRes = await withDbRetry(
      () =>
        pool.query<{
          table_name: string;
          column_name: string;
          data_type: string;
          is_nullable: string;
          ordinal_position: number;
        }>(
          `
          SELECT table_name, column_name, data_type, is_nullable, ordinal_position
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = ANY($1::text[])
          ORDER BY table_name, ordinal_position
        `,
          [ALL_PUBLIC_EXPLORER_TABLES]
        ),
      'getArrangedDatasetCatalog columns'
    );

    const countPairs = await mapWithConcurrency(ALL_PUBLIC_EXPLORER_TABLES, 3, (tbl) =>
      withDbRetry(() => pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM public."${tbl}"`), `count ${tbl}`)
        .then((r) => [tbl, r.rows[0]?.cnt ?? 0] as [string, number])
        .catch(() => [tbl, 0] as [string, number])
    );
    const storedValues = await fetchStoredColumnValueHints();
    const countMap = new Map<string, number>(countPairs);

    const colsByTable = new Map<string, SqlColumnInfo[]>();
    for (const row of colRes.rows) {
      const list = colsByTable.get(row.table_name) || [];
      list.push({
        columnName: row.column_name,
        dataType: row.data_type,
        isNullable: row.is_nullable === 'YES',
      });
      colsByTable.set(row.table_name, list);
    }

    const datasets: SqlDatasetInfo[] = DATASET_META.map((ds) => ({
      id: ds.id,
      label: ds.id,
      title: ds.title,
      description: ds.description,
      tables: ds.tables.map((tbl) => {
        const fullName = `${ds.id}.${tbl}`;
        return {
          datasetId: ds.id,
          tableName: tbl,
          fullName,
          tableType: ds.id === 'tfl_analytics' ? 'VIEW' : 'BASE TABLE',
          rowCount: countMap.get(tbl) ?? 0,
          description: TABLE_DESCRIPTIONS[fullName] || '',
          columns: colsByTable.get(tbl) || [],
        };
      }),
    }));

    return { datasets, storedValues };
  })().finally(() => {
    inFlightCatalog = null;
  });

  return inFlightCatalog;
}

/**
 * Strips SQL comments and single-quoted string contents for safe keyword/statement inspection.
 */
function stripCommentsAndStringsForSafetyCheck(sql: string): {
  strippedCommentsSql: string;
  skeletonUpper: string;
} {
  let outNoComments = '';
  let skeleton = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        outNoComments += '\n';
        skeleton += ' ';
      }
      i++;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        outNoComments += ' ';
        skeleton += ' ';
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    if (inSingle) {
      outNoComments += ch;
      if (ch === "'" && next === "'") {
        outNoComments += next;
        i += 2;
        continue;
      }
      if (ch === "'") {
        inSingle = false;
        skeleton += "'";
      }
      i++;
      continue;
    }

    if (inDouble) {
      outNoComments += ch;
      skeleton += ch;
      if (ch === '"' && next === '"') {
        outNoComments += next;
        skeleton += next;
        i += 2;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
      }
      i++;
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i += 2;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      outNoComments += ch;
      skeleton += "'";
      i++;
      continue;
    }

    if (ch === '"') {
      inDouble = true;
      outNoComments += ch;
      skeleton += ch;
      i++;
      continue;
    }

    outNoComments += ch;
    skeleton += ch;
    i++;
  }

  return {
    strippedCommentsSql: outNoComments.trim(),
    skeletonUpper: skeleton.toUpperCase(),
  };
}

/**
 * Normalizes optional BigQuery-style backtick identifiers (`tfl_warehouse.line_status_snapshots`)
 * and logical dataset qualifiers (tfl_warehouse.x / tfl_analytics.x / tfl_live.x) outside string literals
 * to PostgreSQL public.x so both BigQuery and PostgreSQL naming habits execute cleanly.
 */
function normalizeDatasetAndBacktickSyntax(sql: string): string {
  const rewriteOutsideQuotes = (segment: string): string => {
    // 1. Convert `a.b` or `col` backticks to double-quoted identifiers
    const unbackticked = segment.replace(/`([^`]+)`/g, (_m, inner: string) =>
      inner
        .split('.')
        .map((part) => `"${part.trim().replace(/"/g, '""')}"`)
        .join('.')
    );
    // 2. Map logical dataset prefixes (tfl_warehouse / tfl_analytics / tfl_live) -> public
    return unbackticked
      .replace(
        /(?:"(?:tfl_warehouse|tfl_analytics|tfl_live)"|\b(?:tfl_warehouse|tfl_analytics|tfl_live)\b)\s*\.\s*(?:"([a-zA-Z_][a-zA-Z0-9_]*)"|([a-zA-Z_][a-zA-Z0-9_]*))/gi,
        (_m, qName?: string, plainName?: string) => `"public"."${qName || plainName}"`
      );
  };

  let out = '';
  let buf = '';
  let i = 0;
  let inSingle = false;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (inSingle) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i++;
      continue;
    }
    if (ch === "'") {
      if (buf) {
        out += rewriteOutsideQuotes(buf);
        buf = '';
      }
      inSingle = true;
      out += ch;
      i++;
      continue;
    }
    buf += ch;
    i++;
  }
  if (buf) {
    out += rewriteOutsideQuotes(buf);
  }
  return out;
}

const FORBIDDEN_SQL_KEYWORDS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'TRUNCATE',
  'CREATE',
  'GRANT',
  'REVOKE',
  'COPY',
  'CALL',
  'DO',
  'EXECUTE',
  'PREPARE',
  'DEALLOCATE',
  'LOCK',
  'VACUUM',
  'REINDEX',
  'CLUSTER',
  'SET',
  'RESET',
  'LISTEN',
  'NOTIFY',
  'LOAD',
  'IMPORT',
  'ATTACH',
  'MERGE',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
];

const BLOCKED_TARGETS = [
  'USERS',
  'PG_CATALOG',
  'INFORMATION_SCHEMA',
  'PG_TOAST',
  'PG_TEMP',
  'PG_AUTHID',
  'PG_SHADOW',
  'PG_ROLES',
  'PG_USER',
  'PG_READ_FILE',
  'PG_READ_BINARY_FILE',
  'PG_LS_DIR',
  'PG_LS_LOGDIR',
  'PG_LS_WALDIR',
  'PG_STAT_ACTIVITY',
  'PG_TERMINATE_BACKEND',
  'PG_CANCEL_BACKEND',
  'PG_SLEEP',
  'DBLINK',
  'LO_IMPORT',
  'LO_EXPORT',
  'CURRENT_SETTING',
  'SET_CONFIG',
  'XMLTABLE',
  'QUERY_TO_XML',
  'TABLE_TO_XML',
  'INET_SERVER_ADDR',
  'INET_CLIENT_ADDR',
  'CURRENT_USER',
  'SESSION_USER',
  'CURRENT_DATABASE',
  'VERSION',
];

const PG_TYPE_NAMES: Record<number, string> = {
  16: 'boolean',
  20: 'bigint',
  21: 'smallint',
  23: 'integer',
  25: 'text',
  114: 'json',
  700: 'real',
  701: 'double precision',
  1043: 'varchar',
  1082: 'date',
  1114: 'timestamp',
  1184: 'timestamptz',
  1700: 'numeric',
  3802: 'jsonb',
};

export function validateAndPrepareReadOnlySql(rawSql: string): {
  valid: boolean;
  preparedSql?: string;
  isExplain?: boolean;
  error?: string;
} {
  if (!rawSql || !rawSql.trim()) {
    return { valid: false, error: 'Please enter a SQL SELECT query.' };
  }
  if (rawSql.length > 10_000) {
    return { valid: false, error: 'Query exceeds maximum allowed length (10,000 characters).' };
  }
  if (/\$[a-zA-Z0-9_]*\$/.test(rawSql)) {
    return {
      valid: false,
      error: 'Dollar-quoted SQL strings are blocked by workbench security policy.',
    };
  }

  const normalized = normalizeDatasetAndBacktickSyntax(rawSql.trim());
  const { strippedCommentsSql, skeletonUpper } = stripCommentsAndStringsForSafetyCheck(normalized);

  const cleanSql = strippedCommentsSql.replace(/;\s*$/, '').trim();
  const cleanSkeleton = skeletonUpper.replace(/;\s*$/, '').trim();

  if (!cleanSql) {
    return { valid: false, error: 'Please enter a non-empty SQL query.' };
  }

  if (cleanSkeleton.includes(';')) {
    return {
      valid: false,
      error: 'Multiple SQL statements are not allowed. Run one SELECT query at a time.',
    };
  }

  if (/\b(PG_STAT_[A-Z0-9_]*|PG_GET_[A-Z0-9_]*|PG_ADVISORY_[A-Z0-9_]*)\b/.test(cleanSkeleton)) {
    return {
      valid: false,
      error: 'Access to internal PostgreSQL system functions is restricted.',
    };
  }

  const startsWithSelect = /^(SELECT|WITH)\b/.test(cleanSkeleton);
  const startsWithExplain = /^EXPLAIN\b/.test(cleanSkeleton);

  if (!startsWithSelect && !startsWithExplain) {
    return {
      valid: false,
      error: 'Only read-only SELECT, WITH, or EXPLAIN queries are permitted in this workbench.',
    };
  }

  if (startsWithExplain) {
    const explainBody = cleanSkeleton.replace(/^EXPLAIN\s*(?:\([^)]*\)\s*)?/i, '').trim();
    if (!/^(SELECT|WITH)\b/.test(explainBody)) {
      return {
        valid: false,
        error: 'EXPLAIN may only inspect SELECT or WITH queries.',
      };
    }
  }

  for (const kw of FORBIDDEN_SQL_KEYWORDS) {
    const rx = new RegExp(`\\b${kw}\\b`);
    if (rx.test(cleanSkeleton)) {
      return {
        valid: false,
        error: `Read-only workbench blocked forbidden SQL keyword "${kw}".`,
      };
    }
  }

  for (const blocked of BLOCKED_TARGETS) {
    const rx = new RegExp(`\\b${blocked}\\b`);
    if (rx.test(cleanSkeleton)) {
      return {
        valid: false,
        error: `Access to "${blocked.toLowerCase()}" is restricted in the public SQL workbench.`,
      };
    }
  }

  return {
    valid: true,
    preparedSql: cleanSql,
    isExplain: startsWithExplain,
  };
}

export async function executeReadOnlySqlQuery(rawSql: string): Promise<SqlQueryResult> {
  const check = validateAndPrepareReadOnlySql(rawSql);
  if (!check.valid || !check.preparedSql) {
    throw new Error(check.error || 'Invalid SQL query.');
  }

  const client: PoolClient = await withDbRetry(() => pool.connect(), 'executeReadOnlySqlQuery.connect');
  client.on('error', () => {});

  const startedAt = Date.now();
  const MAX_ROWS = 500;

  try {
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '8000ms'");

    if (check.isExplain) {
      const explainRes = await client.query(check.preparedSql);
      await client.query('ROLLBACK');
      const cols = explainRes.fields.map((f) => ({
        name: f.name,
        dataType: PG_TYPE_NAMES[f.dataTypeID] || 'text',
      }));
      return {
        columns: cols,
        rows: explainRes.rows.slice(0, MAX_ROWS),
        rowCount: Math.min(explainRes.rows.length, MAX_ROWS),
        truncated: explainRes.rows.length > MAX_ROWS,
        executionMs: Date.now() - startedAt,
        executedSql: check.preparedSql,
      };
    }

    await client.query(`DECLARE _tfl_workbench_cur NO SCROLL CURSOR FOR ${check.preparedSql}`);
    const fetchRes = await client.query(`FETCH FORWARD ${MAX_ROWS + 1} FROM _tfl_workbench_cur`);
    await client.query('CLOSE _tfl_workbench_cur').catch(() => {});
    await client.query('ROLLBACK');

    const truncated = fetchRes.rows.length > MAX_ROWS;
    const rows = truncated ? fetchRes.rows.slice(0, MAX_ROWS) : fetchRes.rows;
    const columns = fetchRes.fields.map((f) => ({
      name: f.name,
      dataType: PG_TYPE_NAMES[f.dataTypeID] || 'text',
    }));

    return {
      columns,
      rows,
      rowCount: rows.length,
      truncated,
      executionMs: Date.now() - startedAt,
      executedSql: check.preparedSql,
    };
  } catch (err: unknown) {
    await client.query('ROLLBACK').catch(() => {});
    const pgErr = err as Error & { code?: string };
    const code = String(pgErr?.code || '');
    if (code === '57014') {
      throw new Error('Query exceeded the 8-second read-only execution timeout.');
    }
    if (code === '42601' || code === '42P01' || code === '42703' || code === '42883') {
      throw new Error(pgErr.message || 'Invalid SQL syntax or unknown table/column name.');
    }
    throw new Error('Query could not be executed in the read-only workbench.');
  } finally {
    client.release();
  }
}
