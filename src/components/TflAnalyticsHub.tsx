import React, { useState, useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Download,
  FlaskConical,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getLineConfig } from '../data/tflLineConfigs';
import { TflSqlWorkbench } from './TflSqlWorkbench';

export interface AnalyticsHubPayload {
  generatedAt: string;
  warehouse: {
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
  };
  dataQuality: {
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
    topGaps: Array<{
      dateLondon: string;
      startTimeLondon: string;
      endTimeLondon: string;
      missingMinutes: number;
      affectedLines: string[];
    }>;
    lineCompleteness: Array<{
      line: string;
      observedSnapshots: number;
      missingMinutesEstimate: number;
      completenessPct: number;
      lastSeenUtc: string | null;
    }>;
    recentRuns: Array<{
      startedAt: string;
      finishedAt: string;
      source: string;
      status: 'ok' | 'error';
      recordsWritten: number;
      fetchMs: number;
      errorMessage: string | null;
    }>;
  };
  leadInsight: {
    headline: string;
    summary: string;
    networkDisruptionPct: number;
    topSlot: {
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
    } | null;
    topSlots: Array<{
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
    }>;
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
      dailyTrend: Array<{
        dateLondon: string;
        resolvedCount: number;
        avgDurationMinutes: number | null;
        medianDurationMinutes: number | null;
        disruptionPct: number;
      }>;
    };
    weekdayHourHeatmap: Array<{
      weekday: string;
      hourLondon: number;
      totalChecks: number;
      disruptedChecks: number;
      disruptionPct: number;
    }>;
  };
  causes: {
    totalDisruptionEventsWithReason: number;
    totalUniqueReasons: number;
    classifiedUniqueReasons: number;
    pendingUniqueReasons: number;
    verifiedSampleCount: number;
    categories: Array<{
      category: string;
      eventCount: number;
      uniqueReasonsCount: number;
      sharePct: number;
      avgDurationMinutes: number | null;
    }>;
    labels: Array<{
      reasonHash: string;
      reasonText: string;
      category: string;
      rationale: string;
      modelName: string;
      humanVerified: boolean;
      verifiedByUid: string | null;
      verifiedNote: string | null;
      occurrences: number;
      lines: string[];
      avgDurationMinutes: number | null;
    }>;
  };
  forecast: {
    trainedOnCount: number;
    testedOnCount: number;
    trainDateRange: string;
    testDateRange: string;
    baseDisruptionRatePct: number;
    naiveBaseline: {
      modelName: string;
      brierScore: number;
      logLoss: number;
      rocAuc: number;
      accuracyAt50: number;
      sampleCount: number;
    };
    gbdtModel: {
      modelName: string;
      brierScore: number;
      logLoss: number;
      rocAuc: number;
      accuracyAt50: number;
      sampleCount: number;
    };
    comparison: {
      brierImprovementPct: number;
      logLossImprovementPct: number;
      aucDelta: number;
      verdict: string;
    };
    featureImportance: Array<{ feature: string; splits: number; gainPct: number }>;
    next24hGrid: Array<{
      line: string;
      weekday: string;
      hourLondon: number;
      hourLabel: string;
      naiveProbPct: number;
      gbdtProbPct: number;
    }>;
  };
  latestEval: {
    runAt: string;
    modelName: string;
    totalQuestions: number;
    passedQuestions: number;
    failedQuestions: number;
    accuracyPct: number;
    avgLatencyMs: number;
    categoryBreakdown: Array<{
      category: string;
      total: number;
      passed: number;
      accuracyPct: number;
    }>;
    results: Array<{
      id: string;
      category: string;
      question: string;
      expectedValue: string | number;
      groundTruthFormula: string;
      passed: boolean;
      actualAnswerSnippet: string;
      extractedMatch: string | null;
      missReason: string | null;
      toolsCalled: string[];
      latencyMs: number;
    }>;
  } | null;
}

export type HubSection = 'insight' | 'quality' | 'causes' | 'forecast' | 'evals' | 'sql';

interface AnalyticsHubViewProps {
  data: AnalyticsHubPayload | null;
  loading: boolean;
  error: string | null;
  activeSection: HubSection;
  onSectionChange: (sec: HubSection) => void;
  onRefresh: () => void;
}

const CAUSE_CATEGORY_OPTIONS = [
  'Signal Failure',
  'Train Cancellations / Fleet',
  'Staff Shortage',
  'Passenger Incident',
  'Track / Infrastructure Work',
  'Weather',
  'Planned Closure',
  'Other',
];

const WEEKDAYS_SHORT = [
  { full: 'Monday', short: 'Mon' },
  { full: 'Tuesday', short: 'Tue' },
  { full: 'Wednesday', short: 'Wed' },
  { full: 'Thursday', short: 'Thu' },
  { full: 'Friday', short: 'Fri' },
  { full: 'Saturday', short: 'Sat' },
  { full: 'Sunday', short: 'Sun' },
];

function formatAge(seconds: number | null): string {
  if (seconds === null) return '—';
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s ago`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m ago`;
}

export const AnalyticsHubView: React.FC<AnalyticsHubViewProps> = ({
  data,
  loading,
  error,
  activeSection,
  onSectionChange,
  onRefresh,
}) => {
  const { user, getFreshToken, signInWithGoogle } = useAuth();
  const [rollupTab, setRollupTab] = useState<'daily' | 'weekly' | 'hourly'>('daily');
  const [evalFilter, setEvalFilter] = useState<'all' | 'passed' | 'failed'>('all');
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [categoryDrafts, setCategoryDrafts] = useState<Record<string, string>>({});

  const ensureAuthToken = async (): Promise<string | null> => {
    let token = await getFreshToken();
    if (!token) {
      token = await signInWithGoogle();
    }
    return token;
  };

  const handleSyncWarehouse = async () => {
    setActionBusy('sync');
    setActionNotice(null);
    try {
      const token = await ensureAuthToken();
      if (!token) {
        setActionNotice('Google Sign-In is required to sync records into the warehouse.');
        return;
      }
      const res = await fetch('/api/db/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Sync failed');
      setActionNotice(
        `Synced ${json.backfillSnapshotsWritten.toLocaleString()} archive line-records & ${json.livePollWritten} live records.`
      );
      onRefresh();
    } catch (err: unknown) {
      setActionNotice(err instanceof Error ? err.message : 'Warehouse sync failed');
    } finally {
      setActionBusy(null);
    }
  };

  const handleProtectedCsvExport = async (mode: 'snapshots' | 'daily') => {
    setActionBusy(`export-${mode}`);
    setActionNotice(null);
    try {
      const token = await ensureAuthToken();
      if (!token) {
        setActionNotice('Owner Google Sign-In is required to export bulk CSV archives.');
        return;
      }
      const res = await fetch(`/api/export/sheets.csv?mode=${mode}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        let msg = 'Restricted CSV export blocked.';
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson.error) msg = errJson.error;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = mode === 'daily' ? 'tfl_daily_aggregates.csv' : 'tfl_snapshots_export.csv';
      a.click();
      URL.revokeObjectURL(url);
      setActionNotice(
        `Downloaded ${mode === 'daily' ? 'tfl_daily_aggregates.csv' : 'tfl_snapshots_export.csv'} safely.`
      );
    } catch (err: unknown) {
      setActionNotice(err instanceof Error ? err.message : 'CSV export blocked by security policy.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleClassifyCauses = async () => {
    setActionBusy('classify');
    setActionNotice(null);
    try {
      const token = await ensureAuthToken();
      if (!token) {
        setActionNotice('Google Sign-In is required to run one-time Gemini classification.');
        return;
      }
      const res = await fetch('/api/db/causes/classify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Classification failed');
      setActionNotice(
        `Classified ${json.newlyClassified} unseen unique disruption reason(s) via ${json.modelUsed}.`
      );
      onRefresh();
    } catch (err: unknown) {
      setActionNotice(err instanceof Error ? err.message : 'Classification failed');
    } finally {
      setActionBusy(null);
    }
  };

  const handleVerifyCause = async (reasonHash: string, defaultCategory: string) => {
    setActionBusy(`verify-${reasonHash}`);
    setActionNotice(null);
    try {
      const token = await ensureAuthToken();
      if (!token) {
        setActionNotice('Sign in with Google to mark spot-check verifications.');
        return;
      }
      const chosenCategory = categoryDrafts[reasonHash] || defaultCategory;
      const res = await fetch('/api/db/causes/verify', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reasonHash,
          category: chosenCategory,
          humanVerified: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Verification failed');
      setActionNotice(`Verified cause label as "${chosenCategory}".`);
      onRefresh();
    } catch (err: unknown) {
      setActionNotice(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setActionBusy(null);
    }
  };

  const handleRunEvalBenchmark = async () => {
    setActionBusy('evals');
    setActionNotice(null);
    try {
      const token = await ensureAuthToken();
      if (!token) {
        setActionNotice('Sign in with Google to run the 45-question SignalBox benchmark.');
        return;
      }
      const res = await fetch('/api/db/evals/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ maxQuestions: 45 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Eval run failed');
      setActionNotice(
        `SignalBox Evaluation Complete: ${json.report.passedQuestions}/${json.report.totalQuestions} (${json.report.accuracyPct}%) passed.`
      );
      onRefresh();
    } catch (err: unknown) {
      setActionNotice(err instanceof Error ? err.message : 'Eval benchmark failed');
    } finally {
      setActionBusy(null);
    }
  };

  const heatmapLookup = useMemo(() => {
    const m = new Map<string, { pct: number; total: number; disrupted: number }>();
    if (!data) return m;
    for (const c of data.leadInsight.weekdayHourHeatmap) {
      m.set(`${c.weekday}|${c.hourLondon}`, {
        pct: c.disruptionPct,
        total: c.totalChecks,
        disrupted: c.disruptedChecks,
      });
    }
    return m;
  }, [data]);

  const upcomingForecastHours = useMemo(() => {
    if (!data) return [];
    const seen: Array<{ hourLondon: number; hourLabel: string; weekday: string }> = [];
    const keys = new Set<string>();
    for (const cell of data.forecast.next24hGrid) {
      const k = `${cell.weekday}|${cell.hourLondon}`;
      if (!keys.has(k)) {
        keys.add(k);
        seen.push({
          hourLondon: cell.hourLondon,
          hourLabel: cell.hourLabel,
          weekday: cell.weekday,
        });
      }
      if (seen.length >= 12) break;
    }
    return seen;
  }, [data]);

  const forecastLines = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.forecast.next24hGrid.map((c) => c.line)));
  }, [data]);

  if (loading && !data && activeSection !== 'sql') {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
        <RefreshCw className="w-6 h-6 text-[#0019A8] animate-spin mx-auto mb-3" />
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          Computing SQL warehouse rollups, ML forecast & telemetry analytics...
        </p>
      </div>
    );
  }

  if (error && !data && activeSection !== 'sql') {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-6 text-sm text-red-800 dark:text-red-200 flex items-center justify-between gap-4">
        <span>{error}</span>
        <button
          onClick={onRefresh}
          className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data && activeSection !== 'sql') return null;

  const warehouse = data?.warehouse;
  const dataQuality = data?.dataQuality;
  const leadInsight = data?.leadInsight;
  const causes = data?.causes;
  const forecast = data?.forecast;
  const latestEval = data?.latestEval ?? null;

  const evalRows = latestEval
    ? latestEval.results.filter((r) => {
        if (evalFilter === 'passed') return r.passed;
        if (evalFilter === 'failed') return !r.passed;
        return true;
      })
    : [];

  return (
    <div className="space-y-6">
      {/* Top Sub-Navigation & Analyst Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: 'insight' as HubSection, label: 'Lead Insight & SQL Models', icon: TrendingUp },
            { id: 'quality' as HubSection, label: 'Data Health & Gaps', icon: Activity },
            { id: 'causes' as HubSection, label: 'Cause Classification', icon: Sparkles },
            { id: 'forecast' as HubSection, label: 'Disruption Forecast (GBDT)', icon: Cpu },
            { id: 'evals' as HubSection, label: 'SignalBox Evals (45 Qs)', icon: FlaskConical },
            { id: 'sql' as HubSection, label: 'SQL Workbench', icon: Terminal },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSectionChange(tab.id)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0019A8] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void handleProtectedCsvExport('snapshots')}
            disabled={actionBusy !== null}
            title={
              user
                ? 'Download raw snapshot CSV archive (Owner authorized)'
                : 'Owner Google Sign-In required to export bulk snapshot CSV'
            }
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" />
            <span>
              {actionBusy === 'export-snapshots' ? 'Exporting...' : 'Export Snapshots CSV'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void handleProtectedCsvExport('daily')}
            disabled={actionBusy !== null}
            title={
              user
                ? 'Download daily rollups CSV archive (Owner authorized)'
                : 'Owner Google Sign-In required to export daily rollup CSV'
            }
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-blue-600" />
            <span>
              {actionBusy === 'export-daily' ? 'Exporting...' : 'Export Daily Rollups CSV'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleSyncWarehouse}
            disabled={actionBusy !== null}
            className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Database className={`w-3.5 h-3.5 ${actionBusy === 'sync' ? 'animate-spin' : ''}`} />
            <span>{actionBusy === 'sync' ? 'Syncing...' : 'Sync Warehouse'}</span>
          </button>
        </div>
      </div>

      {actionNotice && (
        <div className="px-4 py-2.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/30 text-xs font-medium text-blue-900 dark:text-blue-200 flex items-center justify-between gap-2">
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-xs underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* SECTION 1: LEAD INSIGHT CASE STUDY + SQL AGGREGATE MODELS */}
      {activeSection === 'insight' && warehouse && leadInsight && (
        <div className="space-y-6">
          {/* Lead Analytical Finding Banner */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
              <div className="space-y-2 max-w-3xl">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#DC241F] dark:text-red-400">
                  Case Study Lead Finding · {warehouse.totals.minDate} to {warehouse.totals.maxDate}
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50 leading-snug">
                  {leadInsight.headline}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed tabular-nums">
                  {leadInsight.summary}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-3 shrink-0">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Line-Minute Rows
                  </div>
                  <div className="text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                    {warehouse.totals.totalLineRows.toLocaleString()}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Resolved Incidents
                  </div>
                  <div className="text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                    {leadInsight.durationFinding.resolvedCount}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Median / Mean Dur.
                  </div>
                  <div className="text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                    {leadInsight.durationFinding.medianMinutes ?? '—'}m /{' '}
                    {leadInsight.durationFinding.meanMinutes ?? '—'}m
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Duration Trend
                  </div>
                  <div className="text-lg font-extrabold text-slate-900 dark:text-slate-100 capitalize">
                    {leadInsight.durationFinding.trendDirection}
                  </div>
                </div>
              </div>
            </div>

            {/* Weekday x London Hour Network Disruption Heatmap */}
            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Network Disruption Probability by Weekday & London Hour
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    % of line-minute snapshots with Minor/Severe delays or closures across all 11 lines
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-block w-3 h-3 rounded-xs bg-emerald-100 dark:bg-emerald-950 border border-emerald-300 dark:border-emerald-800" />
                  <span>&lt;25%</span>
                  <span className="inline-block w-3 h-3 rounded-xs bg-amber-200 dark:bg-amber-900/70" />
                  <span>25–55%</span>
                  <span className="inline-block w-3 h-3 rounded-xs bg-red-500/80" />
                  <span>&gt;55%</span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[11px] tabular-nums">
                  <thead>
                    <tr className="text-slate-500 dark:text-slate-400">
                      <th className="text-left py-1.5 pr-2 font-semibold w-12">Day</th>
                      {Array.from({ length: 24 }, (_, h) => (
                        <th key={h} className="text-center py-1 px-0.5 font-medium">
                          {String(h).padStart(2, '0')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {WEEKDAYS_SHORT.map((wd) => (
                      <tr key={wd.full}>
                        <td className="py-1 pr-2 font-semibold text-slate-700 dark:text-slate-300">
                          {wd.short}
                        </td>
                        {Array.from({ length: 24 }, (_, h) => {
                          const cell = heatmapLookup.get(`${wd.full}|${h}`);
                          const hasData = cell && cell.total > 0;
                          const pct = cell?.pct || 0;
                          let bgClass =
                            'bg-slate-100 dark:bg-slate-800/40 text-slate-400 dark:text-slate-600';
                          if (hasData) {
                            if (pct >= 70) bgClass = 'bg-red-600 text-white font-bold';
                            else if (pct >= 55) bgClass = 'bg-red-400/80 text-white font-semibold';
                            else if (pct >= 35)
                              bgClass =
                                'bg-amber-200 dark:bg-amber-800/70 text-amber-950 dark:text-amber-100';
                            else if (pct >= 15)
                              bgClass =
                                'bg-yellow-100 dark:bg-yellow-900/40 text-slate-800 dark:text-slate-200';
                            else
                              bgClass =
                                'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200';
                          }
                          return (
                            <td key={h} className="p-0.5">
                              <div
                                title={
                                  hasData
                                    ? `${wd.full} ${String(h).padStart(2, '0')}:00 — ${pct}% disrupted (${cell.disrupted}/${cell.total} checks)`
                                    : `${wd.full} ${String(h).padStart(2, '0')}:00 — No observations`
                                }
                                className={`h-7 rounded-xs flex items-center justify-center ${bgClass}`}
                              >
                                {hasData ? Math.round(pct) : '·'}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Top High-Risk (Line, Weekday, Hour) Slots */}
            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
                Highest Disruption (Line × Weekday × Hour) Slots
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left tabular-nums">
                  <thead className="text-[11px] uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-4">Line</th>
                      <th className="py-2 pr-4">Weekday</th>
                      <th className="py-2 pr-4">London Hour</th>
                      <th className="py-2 pr-4 text-right">Disrupted %</th>
                      <th className="py-2 pr-4 text-right">Severe %</th>
                      <th className="py-2 pr-4 text-right">Checks (n)</th>
                      <th className="py-2 text-right">vs Network Avg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {leadInsight.topSlots.slice(0, 6).map((slot, idx) => {
                      const cfg = getLineConfig(slot.line);
                      return (
                        <tr key={`${slot.line}-${slot.weekday}-${slot.hourLondon}-${idx}`}>
                          <td className="py-2 pr-4 font-semibold text-slate-900 dark:text-slate-100">
                            <span className="inline-flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: cfg.color }}
                              />
                              {slot.line}
                            </span>
                          </td>
                          <td className="py-2 pr-4 text-slate-700 dark:text-slate-300">
                            {slot.weekday}
                          </td>
                          <td className="py-2 pr-4 font-mono text-slate-700 dark:text-slate-300">
                            {slot.hourLabel}
                          </td>
                          <td className="py-2 pr-4 text-right font-bold text-red-600 dark:text-red-400">
                            {slot.disruptionPct}%
                          </td>
                          <td className="py-2 pr-4 text-right text-slate-700 dark:text-slate-300">
                            {slot.severePct}%
                          </td>
                          <td className="py-2 pr-4 text-right text-slate-600 dark:text-slate-400">
                            {slot.disruptedChecks}/{slot.totalChecks}
                          </td>
                          <td className="py-2 text-right font-semibold text-slate-900 dark:text-slate-100">
                            {slot.relativeRiskMultiplier}x
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* SQL Warehouse Aggregate Models (Hourly / Daily / Weekly) */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#0019A8] dark:text-blue-400" />
                  <span>Warehouse SQL Aggregate Models (Sheets as Export Only)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Normalized minute-level telemetry aggregated cleanly by day, ISO week, and hour
                </p>
              </div>
              <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-xs font-semibold">
                {(['daily', 'weekly', 'hourly'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setRollupTab(m)}
                    className={`px-3 py-1.5 rounded-md capitalize cursor-pointer ${
                      rollupTab === m
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-xs text-left tabular-nums">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-[11px] uppercase text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 px-3">
                      {rollupTab === 'weekly' ? 'ISO Week' : 'London Date'}
                    </th>
                    {rollupTab === 'hourly' && <th className="py-2 px-3">Hour</th>}
                    <th className="py-2 px-3">Line</th>
                    <th className="py-2 px-3 text-right">Checks</th>
                    <th className="py-2 px-3 text-right">Good</th>
                    <th className="py-2 px-3 text-right">Disrupted</th>
                    <th className="py-2 px-3 text-right">Good Service %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {rollupTab === 'daily' &&
                    warehouse.daily.slice(0, 44).map((r, i) => (
                      <tr key={`${r.dateLondon}-${r.lineName}-${i}`}>
                        <td className="py-1.5 px-3 font-mono">{r.dateLondon}</td>
                        <td className="py-1.5 px-3 font-semibold">{r.lineName}</td>
                        <td className="py-1.5 px-3 text-right">{r.totalChecks}</td>
                        <td className="py-1.5 px-3 text-right text-emerald-700 dark:text-emerald-400">
                          {r.goodChecks}
                        </td>
                        <td className="py-1.5 px-3 text-right text-red-600 dark:text-red-400">
                          {r.disruptedChecks}
                        </td>
                        <td className="py-1.5 px-3 text-right font-bold">{r.goodPct}%</td>
                      </tr>
                    ))}
                  {rollupTab === 'weekly' &&
                    warehouse.weekly.slice(0, 33).map((r, i) => (
                      <tr key={`${r.isoWeek}-${r.lineName}-${i}`}>
                        <td className="py-1.5 px-3 font-mono">{r.isoWeek}</td>
                        <td className="py-1.5 px-3 font-semibold">{r.lineName}</td>
                        <td className="py-1.5 px-3 text-right">{r.totalChecks}</td>
                        <td className="py-1.5 px-3 text-right text-emerald-700 dark:text-emerald-400">
                          {r.goodChecks}
                        </td>
                        <td className="py-1.5 px-3 text-right text-red-600 dark:text-red-400">
                          {r.disruptedChecks}
                        </td>
                        <td className="py-1.5 px-3 text-right font-bold">{r.goodPct}%</td>
                      </tr>
                    ))}
                  {rollupTab === 'hourly' &&
                    warehouse.hourly.slice(0, 44).map((r, i) => (
                      <tr key={`${r.dateLondon}-${r.hourLondon}-${r.lineName}-${i}`}>
                        <td className="py-1.5 px-3 font-mono">{r.dateLondon}</td>
                        <td className="py-1.5 px-3 font-mono">
                          {String(r.hourLondon).padStart(2, '0')}:00
                        </td>
                        <td className="py-1.5 px-3 font-semibold">{r.lineName}</td>
                        <td className="py-1.5 px-3 text-right">{r.totalChecks}</td>
                        <td className="py-1.5 px-3 text-right text-emerald-700 dark:text-emerald-400">
                          {r.goodChecks}
                        </td>
                        <td className="py-1.5 px-3 text-right text-red-600 dark:text-red-400">
                          {r.disruptedChecks}
                        </td>
                        <td className="py-1.5 px-3 text-right font-bold">{r.goodPct}%</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 2: DATA QUALITY & FRESHNESS MONITORING */}
      {activeSection === 'quality' && dataQuality && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Newest Snapshot Age
              </div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-50">
                {formatAge(dataQuality.newestRecordAgeSeconds)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                {dataQuality.newestRecordUtc || '—'}
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Last Successful Pull
              </div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatAge(dataQuality.lastSuccessfulPullAgeSeconds)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Avg latency: {dataQuality.avgFetchMs}ms
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Poll Failures
              </div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-50">
                {dataQuality.failedPollCount}{' '}
                <span className="text-sm font-semibold text-slate-500">
                  / {dataQuality.totalPollRuns} runs
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Failure rate: {dataQuality.failureRatePct}%
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Minute Completeness
              </div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-50">
                {dataQuality.overallCompletenessPct}%
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {dataQuality.totalMissingMinuteGaps} gaps (&gt;2m), max {dataQuality.largestGapMinutes}m
              </div>
            </div>
          </div>

          {/* Line Completeness & Missing-Minute Gaps */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
                Per-Line Snapshot Coverage & Completeness
              </h3>
              <div className="space-y-2.5 tabular-nums">
                {dataQuality.lineCompleteness.map((ln) => {
                  const cfg = getLineConfig(ln.line);
                  return (
                    <div key={ln.line} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {ln.line}
                        </span>
                        <span className="text-slate-600 dark:text-slate-400">
                          {ln.observedSnapshots.toLocaleString()} mins ·{' '}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {ln.completenessPct}%
                          </strong>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${ln.completenessPct}%`,
                            backgroundColor: cfg.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
                Detected Missing-Minute Gaps (&gt;2m interval)
              </h3>
              {dataQuality.topGaps.length === 0 ? (
                <p className="text-xs text-emerald-700 dark:text-emerald-400 py-4">
                  Zero snapshot intervals exceeded 2 minutes across recorded days.
                </p>
              ) : (
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-xs text-left tabular-nums">
                    <thead className="text-[11px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 pr-3">Date</th>
                        <th className="py-2 pr-3">Window (London)</th>
                        <th className="py-2 pr-3 text-right">Missed Mins</th>
                        <th className="py-2">Scope</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {dataQuality.topGaps.map((g, i) => (
                        <tr key={`${g.dateLondon}-${g.startTimeLondon}-${i}`}>
                          <td className="py-2 pr-3 font-mono">{g.dateLondon}</td>
                          <td className="py-2 pr-3 font-mono">
                            {g.startTimeLondon} → {g.endTimeLondon}
                          </td>
                          <td className="py-2 pr-3 text-right font-bold text-amber-700 dark:text-amber-400">
                            {g.missingMinutes}m
                          </td>
                          <td className="py-2 text-slate-600 dark:text-slate-400">
                            {g.affectedLines.length >= 11
                              ? 'All 11 lines'
                              : g.affectedLines.join(', ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* SECTION 3: ONE-TIME GEMINI DISRUPTION CAUSE CLASSIFICATION */}
      {activeSection === 'causes' && causes && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                One-Time Gemini Disruption Cause Categorization
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                {causes.classifiedUniqueReasons} of {causes.totalUniqueReasons} unique disruption
                reasons persisted ({causes.verifiedSampleCount} spot-checked by hand). Gemini runs
                once per unique reason hash and is cached for all queries.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClassifyCauses}
              disabled={actionBusy !== null}
              className="px-4 py-2 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {actionBusy === 'classify'
                  ? 'Classifying...'
                  : causes.pendingUniqueReasons > 0
                  ? `Classify ${causes.pendingUniqueReasons} Unseen Reason(s)`
                  : 'Re-check Unseen Reasons'}
              </span>
            </button>
          </div>

          {/* Category Breakdown Chart */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-4">
              Disruption Events by Standardized Root Cause ({causes.totalDisruptionEventsWithReason}{' '}
              events)
            </h4>
            <div className="space-y-3 tabular-nums">
              {causes.categories.map((cat) => (
                <div key={cat.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {cat.category}
                    </span>
                    <span className="text-slate-600 dark:text-slate-400">
                      {cat.eventCount} events ({cat.uniqueReasonsCount} unique) ·{' '}
                      {cat.avgDurationMinutes !== null
                        ? `avg ${cat.avgDurationMinutes}m · `
                        : ''}
                      <strong className="text-slate-900 dark:text-slate-100">{cat.sharePct}%</strong>
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0019A8] dark:bg-blue-500"
                      style={{ width: `${Math.max(2, cat.sharePct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Human Spot-Check Verification Table */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Spot-Check Sample Verification ({causes.verifiedSampleCount} verified)
              </h4>
              {!user && (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="text-xs font-semibold text-[#0019A8] dark:text-blue-400 underline cursor-pointer"
                >
                  Sign in with Google to verify labels
                </button>
              )}
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2 px-3">Disruption Reason Text</th>
                    <th className="py-2 px-3">Lines / Count</th>
                    <th className="py-2 px-3">Category</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3 text-right">Spot-Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {causes.labels.slice(0, 25).map((lbl) => (
                    <tr key={lbl.reasonHash}>
                      <td className="py-2.5 px-3 max-w-md">
                        <p className="font-medium text-slate-900 dark:text-slate-100 line-clamp-2">
                          {lbl.reasonText}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{lbl.rationale}</p>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-slate-600 dark:text-slate-400">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {lbl.occurrences}x
                        </div>
                        <div className="text-[11px]">{lbl.lines.join(', ')}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={categoryDrafts[lbl.reasonHash] || lbl.category}
                          onChange={(e) =>
                            setCategoryDrafts((prev) => ({
                              ...prev,
                              [lbl.reasonHash]: e.target.value,
                            }))
                          }
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                        >
                          {CAUSE_CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        {lbl.humanVerified ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Verified
                          </span>
                        ) : (
                          <span className="text-slate-500">{lbl.modelName}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleVerifyCause(lbl.reasonHash, lbl.category)}
                          disabled={actionBusy === `verify-${lbl.reasonHash}`}
                          className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                        >
                          {lbl.humanVerified ? 'Update' : 'Verify'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 4: DISRUPTION PROBABILITY FORECAST (BASELINE VS GBDT) */}
      {activeSection === 'forecast' && forecast && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Chronological Holdout Benchmark: Naive Baseline vs. Gradient-Boosted Model
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  Train: {forecast.trainedOnCount} line-hours ({forecast.trainDateRange}) · Holdout
                  Test: {forecast.testedOnCount} line-hours ({forecast.testDateRange}) · Base rate:{' '}
                  {forecast.baseDisruptionRatePct}%
                </p>
              </div>
            </div>

            {/* Model Comparison Table */}
            <div className="overflow-x-auto mt-4">
              <table className="w-full text-xs text-left tabular-nums">
                <thead className="text-[11px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-4">Model</th>
                    <th className="py-2 pr-4 text-right">Brier Score ↓</th>
                    <th className="py-2 pr-4 text-right">Log Loss ↓</th>
                    <th className="py-2 pr-4 text-right">ROC-AUC ↑</th>
                    <th className="py-2 text-right">Accuracy @ 0.50 ↑</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-slate-700 dark:text-slate-300">
                      {forecast.naiveBaseline.modelName}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono">
                      {forecast.naiveBaseline.brierScore}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono">
                      {forecast.naiveBaseline.logLoss}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono">
                      {forecast.naiveBaseline.rocAuc}
                    </td>
                    <td className="py-3 text-right font-mono">
                      {forecast.naiveBaseline.accuracyAt50}%
                    </td>
                  </tr>
                  <tr className="bg-blue-50/50 dark:bg-blue-950/20">
                    <td className="py-3 pr-4 font-bold text-[#0019A8] dark:text-blue-400">
                      {forecast.gbdtModel.modelName}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono font-bold">
                      {forecast.gbdtModel.brierScore}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono font-bold">
                      {forecast.gbdtModel.logLoss}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono font-bold">
                      {forecast.gbdtModel.rocAuc}
                    </td>
                    <td className="py-3 text-right font-mono font-bold">
                      {forecast.gbdtModel.accuracyAt50}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="mt-4 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
              <strong className="font-bold">Honest Assessment: </strong>
              {forecast.comparison.verdict}
            </div>

            {/* Feature Importance */}
            {forecast.featureImportance.length > 0 && (
              <div className="mt-5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                  GBDT Split Gain Importance
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 tabular-nums">
                  {forecast.featureImportance.map((f) => (
                    <div
                      key={f.feature}
                      className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 text-xs flex items-center justify-between"
                    >
                      <span className="font-medium text-slate-700 dark:text-slate-300 truncate pr-2">
                        {f.feature}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-slate-100 shrink-0">
                        {f.gainPct}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Upcoming 12h Line x Hour GBDT Probability Matrix */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-1">
              Upcoming 12-Hour Line Disruption Risk Forecast (GBDT %)
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              Predicted probability of experiencing service disruption over the next 12 London hours
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] tabular-nums">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <th className="text-left py-2 pr-3 font-semibold">Line</th>
                    {upcomingForecastHours.map((h) => (
                      <th
                        key={`${h.weekday}-${h.hourLondon}`}
                        className="text-center py-2 px-1 font-mono"
                      >
                        {h.hourLabel}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {forecastLines.map((ln) => (
                    <tr key={ln}>
                      <td className="py-1.5 pr-3 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {ln}
                      </td>
                      {upcomingForecastHours.map((h) => {
                        const cell = forecast.next24hGrid.find(
                          (c) =>
                            c.line === ln &&
                            c.weekday === h.weekday &&
                            c.hourLondon === h.hourLondon
                        );
                        const p = cell?.gbdtProbPct ?? 0;
                        const cls =
                          p >= 65
                            ? 'bg-red-500/85 text-white font-bold'
                            : p >= 35
                            ? 'bg-amber-200 dark:bg-amber-800/70 text-amber-950 dark:text-amber-100 font-semibold'
                            : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200';
                        return (
                          <td key={`${ln}-${h.hourLondon}`} className="p-0.5">
                            <div
                              title={`${ln} at ${h.hourLabel} (${h.weekday}) — GBDT: ${p}%, Naive: ${cell?.naiveProbPct ?? 0}%`}
                              className={`h-7 rounded-xs flex items-center justify-center ${cls}`}
                            >
                              {Math.round(p)}%
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 5: SIGNALBOX 45-QUESTION EVALUATION SUITE */}
      {activeSection === 'evals' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  SignalBox Automated Ground-Truth Evaluation Suite
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Deterministic reference values computed independently from raw snapshots,
                  disruptions & station topology, tested end-to-end against SignalBox tools.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunEvalBenchmark}
                disabled={actionBusy !== null}
                className="px-4 py-2 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <FlaskConical
                  className={`w-3.5 h-3.5 ${actionBusy === 'evals' ? 'animate-spin' : ''}`}
                />
                <span>
                  {actionBusy === 'evals' ? 'Running 45 Evals...' : 'Run 45-Question Benchmark'}
                </span>
              </button>
            </div>

            {!latestEval ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No SignalBox evaluation run has been saved yet. Click &ldquo;Run 45-Question
                Benchmark&rdquo; to compute and record accuracy.
              </div>
            ) : (
              <div className="space-y-5 mt-5">
                {/* Headline Eval Scorecard */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 tabular-nums">
                  <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50">
                    <div className="text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                      Ground-Truth Score
                    </div>
                    <div className="text-2xl font-extrabold text-emerald-900 dark:text-emerald-200 mt-1">
                      {latestEval.passedQuestions} / {latestEval.totalQuestions}
                    </div>
                    <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                      {latestEval.accuracyPct}% exact match
                    </div>
                  </div>

                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] font-semibold uppercase text-slate-500">Misses</div>
                    <div className="text-2xl font-extrabold text-red-600 dark:text-red-400 mt-1">
                      {latestEval.failedQuestions}
                    </div>
                    <div className="text-xs text-slate-500">Documented below</div>
                  </div>

                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] font-semibold uppercase text-slate-500">
                      Avg Tool+LLM Latency
                    </div>
                    <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 mt-1">
                      {latestEval.avgLatencyMs}ms
                    </div>
                    <div className="text-xs text-slate-500 font-mono">{latestEval.modelName}</div>
                  </div>

                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] font-semibold uppercase text-slate-500">
                      Evaluated At
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
                      {new Date(latestEval.runAt).toLocaleString()}
                    </div>
                  </div>
                </div>

                {/* Category Accuracy Breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                  {latestEval.categoryBreakdown.map((c) => (
                    <div
                      key={c.category}
                      className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between"
                    >
                      <span className="font-mono text-slate-600 dark:text-slate-300">
                        {c.category}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {c.passed}/{c.total} ({c.accuracyPct}%)
                      </span>
                    </div>
                  ))}
                </div>

                {/* Filter + Results Table */}
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-xs font-semibold">
                    {(['all', 'failed', 'passed'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setEvalFilter(f)}
                        className={`px-3 py-1 rounded-md capitalize cursor-pointer ${
                          evalFilter === f
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {f === 'failed'
                          ? `Misses (${latestEval.failedQuestions})`
                          : f === 'passed'
                          ? `Passed (${latestEval.passedQuestions})`
                          : `All (${latestEval.totalQuestions})`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto max-h-[460px]">
                  <table className="w-full text-xs text-left">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="py-2 px-3">ID</th>
                        <th className="py-2 px-3">Question</th>
                        <th className="py-2 px-3">Ground Truth</th>
                        <th className="py-2 px-3">SignalBox Output / Tools</th>
                        <th className="py-2 px-3 text-right">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {evalRows.map((row) => (
                        <tr key={row.id}>
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {row.id}
                          </td>
                          <td className="py-2.5 px-3 max-w-xs text-slate-900 dark:text-slate-100 font-medium">
                            {row.question}
                          </td>
                          <td className="py-2.5 px-3 max-w-xs">
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {String(row.expectedValue)}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {row.groundTruthFormula}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 max-w-sm">
                            <p className="text-slate-700 dark:text-slate-300 line-clamp-2">
                              {row.actualAnswerSnippet}
                            </p>
                            {row.missReason && (
                              <p className="text-[11px] text-red-600 dark:text-red-400 mt-0.5 font-medium">
                                Miss: {row.missReason}
                              </p>
                            )}
                            <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                              Tools: {row.toolsCalled.join(', ') || 'direct'} · {row.latencyMs}ms
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {row.passed ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Pass
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-bold">
                                <XCircle className="w-3.5 h-3.5" />
                                Miss
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION 6: READ-ONLY SQL WORKBENCH & DATASET SCHEMA EXPLORER */}
      {activeSection === 'sql' && <TflSqlWorkbench />}
    </div>
  );
};
