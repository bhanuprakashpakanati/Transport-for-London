import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  pgView,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const lineStatusSnapshots = pgTable(
  'line_status_snapshots',
  {
    id: serial('id').primaryKey(),
    snapshotId: text('snapshot_id').notNull(),
    timestampUtc: timestamp('timestamp_utc', { withTimezone: true }).notNull(),
    dateLondon: text('date_london').notNull(),
    timeLondon: text('time_london').notNull(),
    weekday: text('weekday').notNull(),
    hourLondon: integer('hour_london').notNull(),
    isoWeek: text('iso_week').notNull(),
    monthKey: text('month_key').notNull(),
    quarterKey: text('quarter_key').notNull(),
    lineName: text('line_name').notNull(),
    status: text('status').notNull(),
    severityCode: integer('severity_code'),
    isGoodService: boolean('is_good_service').notNull(),
    reason: text('reason').notNull().default(''),
    source: text('source').notNull().default('tfl_poll'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('line_snapshots_snap_line_idx').on(table.snapshotId, table.lineName),
    index('line_snapshots_date_line_idx').on(table.dateLondon, table.lineName),
    index('line_snapshots_ts_idx').on(table.timestampUtc),
  ]
);

export const disruptionEvents = pgTable(
  'disruption_events',
  {
    id: serial('id').primaryKey(),
    eventKey: text('event_key').notNull().unique(),
    snapshotId: text('snapshot_id').notNull(),
    timestampUtc: timestamp('timestamp_utc', { withTimezone: true }).notNull(),
    dateLondon: text('date_london').notNull(),
    timeLondon: text('time_london').notNull(),
    weekday: text('weekday').notNull(),
    hourLondon: integer('hour_london').notNull(),
    isoWeek: text('iso_week').notNull(),
    monthKey: text('month_key').notNull(),
    quarterKey: text('quarter_key').notNull(),
    lineName: text('line_name').notNull(),
    event: text('event').notNull(),
    status: text('status').notNull(),
    severityCode: integer('severity_code'),
    reason: text('reason').notNull().default(''),
    reasonHash: text('reason_hash'),
    closureText: text('closure_text').notNull().default(''),
    durationMinutes: integer('duration_minutes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('disruption_events_date_line_idx').on(table.dateLondon, table.lineName),
    index('disruption_events_reason_hash_idx').on(table.reasonHash),
  ]
);

export const disruptionCauseLabels = pgTable('disruption_cause_labels', {
  reasonHash: text('reason_hash').primaryKey(),
  reasonText: text('reason_text').notNull(),
  category: text('category').notNull(),
  rationale: text('rationale').notNull().default(''),
  modelName: text('model_name').notNull(),
  humanVerified: boolean('human_verified').notNull().default(false),
  verifiedByUid: text('verified_by_uid'),
  verifiedNote: text('verified_note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ingestionRuns = pgTable(
  'ingestion_runs',
  {
    id: serial('id').primaryKey(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }).notNull(),
    source: text('source').notNull(),
    status: text('status').notNull(),
    recordsWritten: integer('records_written').notNull().default(0),
    fetchMs: integer('fetch_ms').notNull().default(0),
    errorMessage: text('error_message'),
  },
  (table) => [index('ingestion_runs_started_idx').on(table.startedAt)]
);

export const evalRuns = pgTable(
  'eval_runs',
  {
    id: serial('id').primaryKey(),
    runAt: timestamp('run_at', { withTimezone: true }).defaultNow().notNull(),
    runByUid: text('run_by_uid'),
    modelName: text('model_name').notNull(),
    totalQuestions: integer('total_questions').notNull(),
    passedQuestions: integer('passed_questions').notNull(),
    accuracyPct: real('accuracy_pct').notNull(),
    resultsJson: jsonb('results_json').notNull(),
  },
  (table) => [index('eval_runs_run_at_idx').on(table.runAt)]
);

export const currentLineStatus = pgTable('current_line_status', {
  lineName: text('line_name').primaryKey(),
  status: text('status').notNull(),
  severity: text('severity').notNull(),
  reason: text('reason').notNull().default(''),
  closureText: text('closure_text').notNull().default(''),
  updatedAtUtc: text('updated_at_utc').notNull(),
  syncedAt: timestamp('synced_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tubeStations = pgTable('tube_stations', {
  stationName: text('station_name').primaryKey(),
  lat: real('lat').notNull(),
  lon: real('lon').notNull(),
  linesServed: text('lines_served').notNull(),
  lineCount: integer('line_count').notNull(),
  status: text('status').notNull(),
  severity: text('severity').notNull(),
  reason: text('reason').notNull().default(''),
  syncedAt: timestamp('synced_at', { withTimezone: true }).defaultNow().notNull(),
});

export const forecastPredictions = pgTable(
  'forecast_predictions',
  {
    slotKey: text('slot_key').primaryKey(),
    lineName: text('line_name').notNull(),
    weekday: text('weekday').notNull(),
    hourLondon: integer('hour_london').notNull(),
    hourLabel: text('hour_label').notNull(),
    naiveProbPct: real('naive_prob_pct').notNull(),
    gbdtProbPct: real('gbdt_prob_pct').notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('forecast_predictions_line_idx').on(table.lineName, table.hourLondon)]
);

export const evalCaseResults = pgTable('eval_case_results', {
  caseId: text('case_id').primaryKey(),
  category: text('category').notNull(),
  question: text('question').notNull(),
  expectedValue: text('expected_value').notNull(),
  groundTruthFormula: text('ground_truth_formula').notNull(),
  passed: boolean('passed').notNull(),
  extractedMatch: text('extracted_match'),
  missReason: text('miss_reason'),
  toolsCalled: text('tools_called').notNull().default(''),
  latencyMs: integer('latency_ms').notNull().default(0),
  runAt: timestamp('run_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dailyLineMetrics = pgView('daily_line_metrics', {
  dateLondon: text('date_london'),
  lineName: text('line_name'),
  totalChecks: integer('total_checks'),
  goodChecks: integer('good_checks'),
  disruptedChecks: integer('disrupted_checks'),
  goodPct: real('good_pct'),
  disruptionPct: real('disruption_pct'),
}).as(sql`
  SELECT
    date_london,
    line_name,
    COUNT(*)::int AS total_checks,
    SUM(CASE WHEN is_good_service THEN 1 ELSE 0 END)::int AS good_checks,
    SUM(CASE WHEN NOT is_good_service THEN 1 ELSE 0 END)::int AS disrupted_checks,
    ROUND((SUM(CASE WHEN is_good_service THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 1)::real AS good_pct,
    ROUND((SUM(CASE WHEN NOT is_good_service THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 1)::real AS disruption_pct
  FROM public.line_status_snapshots
  GROUP BY date_london, line_name
`);

export const weeklyLineMetrics = pgView('weekly_line_metrics', {
  isoWeek: text('iso_week'),
  lineName: text('line_name'),
  totalChecks: integer('total_checks'),
  goodChecks: integer('good_checks'),
  disruptedChecks: integer('disrupted_checks'),
  goodPct: real('good_pct'),
  disruptionPct: real('disruption_pct'),
}).as(sql`
  SELECT
    iso_week,
    line_name,
    COUNT(*)::int AS total_checks,
    SUM(CASE WHEN is_good_service THEN 1 ELSE 0 END)::int AS good_checks,
    SUM(CASE WHEN NOT is_good_service THEN 1 ELSE 0 END)::int AS disrupted_checks,
    ROUND((SUM(CASE WHEN is_good_service THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 1)::real AS good_pct,
    ROUND((SUM(CASE WHEN NOT is_good_service THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 1)::real AS disruption_pct
  FROM public.line_status_snapshots
  GROUP BY iso_week, line_name
`);

export const hourlyLineMetrics = pgView('hourly_line_metrics', {
  dateLondon: text('date_london'),
  hourLondon: integer('hour_london'),
  lineName: text('line_name'),
  totalChecks: integer('total_checks'),
  goodChecks: integer('good_checks'),
  disruptedChecks: integer('disrupted_checks'),
  goodPct: real('good_pct'),
}).as(sql`
  SELECT
    date_london,
    hour_london,
    line_name,
    COUNT(*)::int AS total_checks,
    SUM(CASE WHEN is_good_service THEN 1 ELSE 0 END)::int AS good_checks,
    SUM(CASE WHEN NOT is_good_service THEN 1 ELSE 0 END)::int AS disrupted_checks,
    ROUND((SUM(CASE WHEN is_good_service THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 1)::real AS good_pct
  FROM public.line_status_snapshots
  GROUP BY date_london, hour_london, line_name
`);

export const weekdayHourRisk = pgView('weekday_hour_risk', {
  lineName: text('line_name'),
  weekday: text('weekday'),
  hourLondon: integer('hour_london'),
  totalChecks: integer('total_checks'),
  disruptedChecks: integer('disrupted_checks'),
  severeChecks: integer('severe_checks'),
  disruptionPct: real('disruption_pct'),
}).as(sql`
  SELECT
    line_name,
    weekday,
    hour_london,
    COUNT(*)::int AS total_checks,
    SUM(CASE WHEN NOT is_good_service THEN 1 ELSE 0 END)::int AS disrupted_checks,
    SUM(CASE WHEN severity_code = 6 OR status ILIKE '%suspend%' OR status ILIKE '%closure%' OR status ILIKE '%severe%' THEN 1 ELSE 0 END)::int AS severe_checks,
    ROUND((SUM(CASE WHEN NOT is_good_service THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 1)::real AS disruption_pct
  FROM public.line_status_snapshots
  GROUP BY line_name, weekday, hour_london
`);

export const causeBreakdown = pgView('cause_breakdown', {
  category: text('category'),
  eventCount: integer('event_count'),
  uniqueReasons: integer('unique_reasons'),
  resolvedEventsWithDuration: integer('resolved_events_with_duration'),
  avgResolvedMinutes: real('avg_resolved_minutes'),
  verifiedLabelEvents: integer('verified_label_events'),
}).as(sql`
  SELECT
    COALESCE(c.category, 'Unclassified') AS category,
    COUNT(*)::int AS event_count,
    COUNT(DISTINCT d.reason_hash)::int AS unique_reasons,
    COUNT(d.duration_minutes)::int AS resolved_events_with_duration,
    ROUND(AVG(d.duration_minutes)::numeric, 1)::real AS avg_resolved_minutes,
    SUM(CASE WHEN c.human_verified THEN 1 ELSE 0 END)::int AS verified_label_events
  FROM public.disruption_events d
  LEFT JOIN public.disruption_cause_labels c ON d.reason_hash = c.reason_hash
  WHERE COALESCE(NULLIF(TRIM(d.reason), ''), NULLIF(TRIM(d.closure_text), '')) IS NOT NULL
  GROUP BY COALESCE(c.category, 'Unclassified')
`);


