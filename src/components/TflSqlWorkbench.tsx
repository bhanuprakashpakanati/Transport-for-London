import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Columns3,
  Database,
  Download,
  Eye,
  FolderOpen,
  Lock,
  LogIn,
  Play,
  Quote,
  RefreshCw,
  Search,
  Table2,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { isVerifiedOwnerUser } from '../lib/firebase';
import {
  getSqlAutocompleteSuggestions,
  type SqlAutocompleteResult,
  type SqlAutocompleteSuggestion,
  type SqlStoredValuesMap,
  type SqlSuggestionKind,
} from '../utils/tflSqlAutocomplete.ts';

interface SqlColumnInfo {
  columnName: string;
  dataType: string;
  isNullable: boolean;
}

interface SqlTableInfo {
  datasetId: 'tfl_warehouse' | 'tfl_analytics' | 'tfl_live';
  tableName: string;
  fullName: string;
  tableType: 'BASE TABLE' | 'VIEW';
  rowCount: number;
  description: string;
  columns: SqlColumnInfo[];
}

interface SqlDatasetInfo {
  id: 'tfl_warehouse' | 'tfl_analytics' | 'tfl_live';
  label: string;
  title: string;
  description: string;
  tables: SqlTableInfo[];
}

interface SqlQueryResult {
  columns: Array<{ name: string; dataType: string }>;
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  truncated: boolean;
  executionMs: number;
  executedSql: string;
}

interface StarterQuery {
  id: string;
  label: string;
  sql: string;
}

const STARTER_QUERIES: StarterQuery[] = [
  {
    id: 'daily_perf',
    label: 'Daily Line Good Service %',
    sql: `SELECT date_london, line_name, total_checks, good_checks, disrupted_checks, good_pct
FROM tfl_analytics.daily_line_metrics
ORDER BY date_london DESC, good_pct ASC
LIMIT 30;`,
  },
  {
    id: 'worst_slots',
    label: 'Top Daytime Disruption Hours',
    sql: `SELECT line_name, weekday, hour_london, total_checks, disrupted_checks, severe_checks, disruption_pct
FROM tfl_analytics.weekday_hour_risk
WHERE hour_london BETWEEN 6 AND 23
  AND total_checks >= 5
ORDER BY disruption_pct DESC, severe_checks DESC, total_checks DESC
LIMIT 20;`,
  },
  {
    id: 'cause_summary',
    label: 'Disruption Cause Breakdown',
    sql: `SELECT category, event_count, unique_reasons, resolved_events_with_duration, avg_resolved_minutes, verified_label_events
FROM tfl_analytics.cause_breakdown
ORDER BY event_count DESC;`,
  },
  {
    id: 'forecast_check',
    label: 'GBDT vs Naive Forecast Grid',
    sql: `SELECT line_name, weekday, hour_label, naive_prob_pct, gbdt_prob_pct,
       ROUND((gbdt_prob_pct - naive_prob_pct)::numeric, 1) AS model_delta_pct
FROM tfl_live.forecast_predictions
ORDER BY gbdt_prob_pct DESC
LIMIT 25;`,
  },
  {
    id: 'live_stations',
    label: 'Currently Affected Stations',
    sql: `SELECT s.station_name, s.lines_served, s.status, s.severity, s.reason
FROM tfl_live.tube_stations s
WHERE s.severity <> 'good'
ORDER BY s.line_count DESC, s.station_name ASC
LIMIT 50;`,
  },
  {
    id: 'eval_audit',
    label: 'SignalBox Eval Cases Audit',
    sql: `SELECT case_id, category, expected_value, extracted_match, passed, tools_called, latency_ms, miss_reason
FROM tfl_live.eval_case_results
ORDER BY passed ASC, case_id ASC;`,
  },
];

function isNumericPgType(dataType: string): boolean {
  const t = dataType.toLowerCase();
  return (
    t.includes('int') ||
    t.includes('real') ||
    t.includes('double') ||
    t.includes('numeric') ||
    t.includes('decimal')
  );
}

function formatCellValue(val: unknown): { text: string; isNull: boolean } {
  if (val === null || val === undefined) {
    return { text: 'NULL', isNull: true };
  }
  if (typeof val === 'object') {
    return { text: JSON.stringify(val), isNull: false };
  }
  return { text: String(val), isNull: false };
}

function SuggestionKindIcon({ kind }: { kind: SqlSuggestionKind }) {
  switch (kind) {
    case 'dataset':
      return <FolderOpen className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400 shrink-0" />;
    case 'table':
      return <Table2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    case 'view':
      return <Eye className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />;
    case 'column':
      return <Columns3 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />;
    case 'value':
      return <Quote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />;
    case 'keyword':
    default:
      return <Code2 className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />;
  }
}

function renderHighlightedLabel(label: string, range?: [number, number]): React.ReactNode {
  if (!range || range[1] <= range[0]) {
    return label;
  }
  const [start, end] = range;
  return (
    <>
      {label.slice(0, start)}
      <span className="font-bold text-[#0019A8] dark:text-blue-300 bg-blue-100/70 dark:bg-blue-900/50 rounded-xs">
        {label.slice(start, end)}
      </span>
      {label.slice(end)}
    </>
  );
}

export const TflSqlWorkbench: React.FC = () => {
  const { user, getFreshToken, signInWithGoogle } = useAuth();
  const [datasets, setDatasets] = useState<SqlDatasetInfo[]>([]);
  const [storedValues, setStoredValues] = useState<SqlStoredValuesMap>({});
  const [schemaLoading, setSchemaLoading] = useState<boolean>(true);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [schemaFilter, setSchemaFilter] = useState<string>('');

  const [expandedDatasets, setExpandedDatasets] = useState<Record<string, boolean>>({
    tfl_warehouse: true,
    tfl_analytics: true,
    tfl_live: true,
  });
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({
    'tfl_analytics.daily_line_metrics': true,
  });
  const [selectedTableKey, setSelectedTableKey] = useState<string>(
    'tfl_analytics.daily_line_metrics'
  );

  const [sqlText, setSqlText] = useState<string>(STARTER_QUERIES[0].sql);
  const [queryRunning, setQueryRunning] = useState<boolean>(false);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [queryResult, setQueryResult] = useState<SqlQueryResult | null>(null);

  const [acState, setAcState] = useState<SqlAutocompleteResult | null>(null);
  const [acOpen, setAcOpen] = useState<boolean>(false);
  const [acActiveIndex, setAcActiveIndex] = useState<number>(0);
  const [acCoords, setAcCoords] = useState<{ top: number; left: number }>({ top: 44, left: 16 });
  const [mirrorText, setMirrorText] = useState<string>('');

  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const mirrorCaretRef = useRef<HTMLSpanElement | null>(null);
  const acListRef = useRef<HTMLDivElement | null>(null);

  const fetchSchemaCatalog = useCallback(async () => {
    setSchemaLoading(true);
    setSchemaError(null);
    try {
      const res = await fetch('/api/db/schema');
      const json = (await res.json()) as {
        datasets?: SqlDatasetInfo[];
        storedValues?: SqlStoredValuesMap;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'Failed to load database datasets.');
      }
      setDatasets(json.datasets || []);
      setStoredValues(json.storedValues || {});
    } catch (err: unknown) {
      setSchemaError(err instanceof Error ? err.message : 'Unable to load dataset catalog.');
    } finally {
      setSchemaLoading(false);
    }
  }, []);

  const runSqlQuery = useCallback(async (queryToRun?: string, promptSignIn = false) => {
    const sql = (queryToRun ?? sqlText).trim();
    if (!sql) return;
    setQueryRunning(true);
    setQueryError(null);
    try {
      let token = await getFreshToken();
      if (!token && promptSignIn) {
        token = await signInWithGoogle();
      }
      if (!token) {
        setQueryError('Sign in with Google to run live Cloud SQL queries.');
        return;
      }
      const res = await fetch('/api/db/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ sql }),
      });
      const json = (await res.json()) as SqlQueryResult & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'SQL query execution failed.');
      }
      setQueryResult(json);
    } catch (err: unknown) {
      setQueryError(err instanceof Error ? err.message : 'Query execution failed.');
      setQueryResult(null);
    } finally {
      setQueryRunning(false);
    }
  }, [getFreshToken, signInWithGoogle, sqlText]);

  useEffect(() => {
    void fetchSchemaCatalog();
  }, [fetchSchemaCatalog]);

  useEffect(() => {
    if (user) {
      void runSqlQuery(STARTER_QUERIES[0].sql, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  const filteredDatasets = useMemo(() => {
    const q = schemaFilter.trim().toLowerCase();
    if (!q) return datasets;
    return datasets
      .map((ds) => {
        const matchedTables = ds.tables.filter((t) => {
          if (t.tableName.toLowerCase().includes(q) || t.fullName.toLowerCase().includes(q)) {
            return true;
          }
          return t.columns.some((c) => c.columnName.toLowerCase().includes(q));
        });
        return { ...ds, tables: matchedTables };
      })
      .filter((ds) => ds.tables.length > 0 || ds.id.toLowerCase().includes(q));
  }, [datasets, schemaFilter]);

  const totalTablesCount = useMemo(
    () => datasets.reduce((acc, ds) => acc + ds.tables.length, 0),
    [datasets]
  );

  const selectedTableMeta = useMemo(() => {
    for (const ds of datasets) {
      const found = ds.tables.find((t) => t.fullName === selectedTableKey);
      if (found) return found;
    }
    return null;
  }, [datasets, selectedTableKey]);

  const insertAtCursor = (snippet: string) => {
    const el = editorRef.current;
    if (!el) {
      setSqlText((prev) => (prev ? `${prev} ${snippet}` : snippet));
      return;
    }
    const start = el.selectionStart ?? sqlText.length;
    const end = el.selectionEnd ?? sqlText.length;
    const next = sqlText.slice(0, start) + snippet + sqlText.slice(end);
    setSqlText(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const updateCaretPopupPosition = useCallback((text: string, cursorPos: number) => {
    setMirrorText(text.slice(0, cursorPos));
    requestAnimationFrame(() => {
      const el = editorRef.current;
      const container = editorContainerRef.current;
      const marker = mirrorCaretRef.current;
      if (!el || !container || !marker) return;

      const popupWidth = 380;
      const rawTop = marker.offsetTop - el.scrollTop + 22;
      const rawLeft = marker.offsetLeft - el.scrollLeft + 8;
      const maxLeft = Math.max(12, container.clientWidth - popupWidth - 12);

      setAcCoords({
        top: Math.max(36, Math.min(rawTop, el.clientHeight + 12)),
        left: Math.max(12, Math.min(rawLeft, maxLeft)),
      });
    });
  }, []);

  const refreshAutocomplete = useCallback(
    (nextSql: string, cursorPos: number, forceShow = false) => {
      const result = getSqlAutocompleteSuggestions(
        nextSql,
        cursorPos,
        datasets,
        storedValues,
        forceShow
      );
      if (result.suggestions.length > 0) {
        setAcState(result);
        setAcOpen(true);
        setAcActiveIndex(0);
        updateCaretPopupPosition(nextSql, cursorPos);
      } else {
        setAcState(null);
        setAcOpen(false);
      }
    },
    [datasets, storedValues, updateCaretPopupPosition]
  );

  const applyAutocompleteSuggestion = useCallback(
    (item: SqlAutocompleteSuggestion) => {
      if (!acState) return;
      const before = sqlText.slice(0, acState.replaceStart);
      const after = sqlText.slice(acState.replaceEnd);

      let inserted = item.insertText;
      let cursorOffset = inserted.length;

      if (item.appendClosingQuote) {
        inserted = `${inserted}'`;
        // Place caret after the closing single quote
        cursorOffset = inserted.length;
      }

      const nextSql = before + inserted + after;
      const nextCursorPos = before.length + cursorOffset;

      setSqlText(nextSql);

      requestAnimationFrame(() => {
        const el = editorRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(nextCursorPos, nextCursorPos);
        }
        if (item.keepOpenAfterInsert) {
          refreshAutocomplete(nextSql, nextCursorPos, true);
        } else {
          setAcOpen(false);
          setAcState(null);
        }
      });
    },
    [acState, refreshAutocomplete, sqlText]
  );

  useEffect(() => {
    if (!acOpen || !acListRef.current) return;
    const activeEl = acListRef.current.querySelector<HTMLElement>('[data-active="true"]');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [acActiveIndex, acOpen]);

  const handlePreviewTable = (fullName: string) => {
    const previewSql = `SELECT *\nFROM ${fullName}\nLIMIT 50;`;
    setSelectedTableKey(fullName);
    setSqlText(previewSql);
    setAcOpen(false);
    void runSqlQuery(previewSql, true);
  };

  const handleDownloadCsv = () => {
    if (!isVerifiedOwnerUser(user)) {
      setQueryError('Owner Google Sign-In is required to export SQL result CSV files.');
      return;
    }
    if (!queryResult || queryResult.columns.length === 0) return;
    const escapeCell = (val: unknown) => {
      if (val === null || val === undefined) return '';
      let raw = typeof val === 'object' ? JSON.stringify(val) : String(val);
      if (/^[=+\-@\t\r]/.test(raw)) {
        raw = `'${raw}`;
      }
      return raw.includes(',') || raw.includes('"') || raw.includes('\n')
        ? `"${raw.replace(/"/g, '""')}"`
        : raw;
    };
    const header = queryResult.columns.map((c) => escapeCell(c.name)).join(',');
    const lines = queryResult.rows.map((row) =>
      queryResult.columns.map((c) => escapeCell(row[c.name])).join(',')
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tfl_sql_result_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      setAcOpen(false);
      void runSqlQuery(undefined, true);
      return;
    }

    if (e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      const pos = e.currentTarget.selectionStart ?? sqlText.length;
      refreshAutocomplete(sqlText, pos, true);
      return;
    }

    if (acOpen && acState && acState.suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcActiveIndex((prev) => (prev + 1) % acState.suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcActiveIndex(
          (prev) => (prev - 1 + acState.suggestions.length) % acState.suggestions.length
        );
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        const chosen = acState.suggestions[acActiveIndex] || acState.suggestions[0];
        if (chosen) applyAutocompleteSuggestion(chosen);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAcOpen(false);
        return;
      }
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      insertAtCursor('  ');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left Schema Explorer Sidebar */}
      <aside className="lg:col-span-4 xl:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Database className="w-4 h-4 text-[#0019A8] dark:text-blue-400" />
              <span>Datasets & Tables</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              {datasets.length} datasets · {totalTablesCount} tables & views
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchSchemaCatalog()}
            disabled={schemaLoading}
            title="Refresh dataset catalog and row counts"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${schemaLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="p-3 border-b border-slate-200 dark:border-slate-800">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={schemaFilter}
              onChange={(e) => setSchemaFilter(e.target.value)}
              placeholder="Filter tables or columns..."
              aria-label="Filter datasets, tables, or columns"
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0019A8]"
            />
          </div>
        </div>

        <div className="max-h-[640px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {schemaError && (
            <div className="p-3 text-xs text-red-600 dark:text-red-400">
              {schemaError}
            </div>
          )}

          {schemaLoading && datasets.length === 0 ? (
            <div className="p-4 space-y-2.5 animate-pulse">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="h-6 rounded bg-slate-100 dark:bg-slate-800" />
              ))}
            </div>
          ) : (
            filteredDatasets.map((ds) => {
              const isDsOpen = expandedDatasets[ds.id] ?? true;
              return (
                <div key={ds.id} className="py-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDatasets((prev) => ({ ...prev, [ds.id]: !isDsOpen }))
                    }
                    className="w-full px-3 py-1.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                        {isDsOpen ? (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <FolderOpen className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400 shrink-0" />
                        <span className="font-mono truncate">{ds.label}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-5 truncate">
                        {ds.title} · {ds.tables.length} items
                      </p>
                    </div>
                  </button>

                  {isDsOpen && (
                    <div className="mt-1 space-y-0.5 pl-4 pr-2">
                      {ds.tables.map((tbl) => {
                        const isTblOpen = expandedTables[tbl.fullName] ?? false;
                        const isSelected = selectedTableKey === tbl.fullName;
                        return (
                          <div key={tbl.fullName}>
                            <div
                              className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 transition-colors ${
                                isSelected
                                  ? 'bg-blue-50/80 dark:bg-blue-950/40 text-[#0019A8] dark:text-blue-300'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedTableKey(tbl.fullName);
                                  setExpandedTables((prev) => ({
                                    ...prev,
                                    [tbl.fullName]: !isTblOpen,
                                  }));
                                }}
                                className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                              >
                                {isTblOpen ? (
                                  <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                                ) : (
                                  <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
                                )}
                                <Table2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                                <span className="text-xs font-mono font-semibold truncate">
                                  {tbl.tableName}
                                </span>
                              </button>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  {tbl.rowCount.toLocaleString()}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handlePreviewTable(tbl.fullName)}
                                  title={`Preview 50 rows from ${tbl.fullName}`}
                                  className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 hover:text-[#0019A8] dark:hover:text-blue-300 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            {isTblOpen && (
                              <div className="ml-5 pl-2.5 py-1 border-l border-slate-200 dark:border-slate-800 space-y-0.5">
                                {tbl.description && (
                                  <p className="text-[10px] text-slate-500 dark:text-slate-400 pb-1 leading-snug">
                                    {tbl.description}
                                  </p>
                                )}
                                {tbl.columns.map((col) => (
                                  <button
                                    key={col.columnName}
                                    type="button"
                                    onClick={() => insertAtCursor(col.columnName)}
                                    title={`Insert column "${col.columnName}" into editor`}
                                    className="w-full flex items-center justify-between gap-2 px-1.5 py-0.5 rounded text-left hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <span className="text-[11px] font-mono text-slate-700 dark:text-slate-300 truncate flex items-center gap-1">
                                      <Columns3 className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                                      <span className="truncate">{col.columnName}</span>
                                    </span>
                                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                      {col.dataType}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Query Editor & Results Grid */}
      <div className="lg:col-span-8 xl:col-span-9 space-y-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          {/* Toolbar */}
          <div className="p-3.5 rounded-t-xl border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Cloud SQL PostgreSQL Query Workbench
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Read-only SELECT sandbox across all warehouse, rollup, live, forecast & eval tables · Accepts BigQuery backticks or schema.table
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {selectedTableMeta && (
                <button
                  type="button"
                  onClick={() => insertAtCursor(selectedTableMeta.fullName)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  Insert {selectedTableMeta.tableName}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setAcOpen(false);
                  void runSqlQuery(undefined, true);
                }}
                disabled={queryRunning}
                className="px-4 py-2 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {queryRunning ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>{queryRunning ? 'Running...' : 'Run Query'}</span>
              </button>
            </div>
          </div>

          {!user && (
            <div className="px-3.5 py-2.5 border-b border-amber-200 dark:border-amber-900/50 bg-amber-50/90 dark:bg-amber-950/30 flex items-center justify-between gap-3 flex-wrap text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  Warehouse query execution is protected by firewall &amp; authentication. Sign in with Google to run live SQL queries.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <LogIn className="w-3 h-3" />
                <span>Sign in with Google</span>
              </button>
            </div>
          )}

          {/* Starter Verification Queries */}
          <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center gap-2 overflow-x-auto">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
              Templates:
            </span>
            {STARTER_QUERIES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  setSqlText(tpl.sql);
                  setAcOpen(false);
                  void runSqlQuery(tpl.sql, true);
                }}
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-[#0019A8] hover:text-[#0019A8] dark:hover:text-blue-400 cursor-pointer whitespace-nowrap shrink-0"
              >
                {tpl.label}
              </button>
            ))}
          </div>

          {/* SQL Code Editor with Caret-Anchored Autocomplete */}
          <div ref={editorContainerRef} className="p-3.5 relative">
            {/* Hidden mirror layer for exact caret coordinates */}
            <div
              ref={mirrorRef}
              aria-hidden="true"
              className="pointer-events-none invisible absolute left-3.5 right-3.5 top-3.5 p-3.5 border border-transparent font-mono text-xs leading-relaxed whitespace-pre-wrap break-words overflow-hidden"
            >
              {mirrorText}
              <span ref={mirrorCaretRef}>&#8203;</span>
            </div>

            <textarea
              ref={editorRef}
              value={sqlText}
              onChange={(e) => {
                const next = e.target.value;
                const pos = e.target.selectionStart ?? next.length;
                setSqlText(next);
                refreshAutocomplete(next, pos, false);
              }}
              onKeyDown={handleEditorKeyDown}
              onBlur={() => setAcOpen(false)}
              onClick={(e) => {
                if (acOpen) {
                  const pos = e.currentTarget.selectionStart ?? sqlText.length;
                  refreshAutocomplete(sqlText, pos, false);
                }
              }}
              rows={7}
              spellCheck={false}
              aria-label="SQL query editor"
              aria-autocomplete="list"
              aria-expanded={acOpen}
              placeholder="SELECT * FROM tfl_analytics.daily_line_metrics ORDER BY date_london DESC LIMIT 25;"
              className="w-full p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0019A8] resize-y"
            />

            {acOpen && acState && acState.suggestions.length > 0 && (
              <div
                style={{ top: `${acCoords.top}px`, left: `${acCoords.left}px` }}
                className="absolute z-30 w-[min(380px,calc(100%-24px))] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden"
                role="listbox"
                aria-label="SQL autocomplete suggestions"
              >
                <div className="px-2.5 py-1.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                  <span className="font-semibold truncate">{acState.contextHint}</span>
                  <span className="font-mono shrink-0">↑↓ · Tab/Enter · Esc</span>
                </div>
                <div ref={acListRef} className="max-h-60 overflow-y-auto divide-y divide-slate-100/70 dark:divide-slate-800/70">
                  {acState.suggestions.map((item, idx) => {
                    const isActive = idx === acActiveIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        data-active={isActive ? 'true' : 'false'}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyAutocompleteSuggestion(item);
                        }}
                        onMouseEnter={() => setAcActiveIndex(idx)}
                        className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-slate-900 dark:text-slate-100'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <SuggestionKindIcon kind={item.kind} />
                          <span className="text-xs font-mono truncate">
                            {renderHighlightedLabel(item.label, item.matchRange)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                            {item.detail}
                          </span>
                          <span className="text-[9px] font-mono uppercase tracking-wide px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                            {item.kind}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-2 flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                Autocomplete active (Ctrl+Space to trigger) · Ctrl/Cmd + Enter to run · 500-row cap · 8s timeout
              </span>
              <button
                type="button"
                onClick={() => {
                  setSqlText('');
                  setAcOpen(false);
                }}
                className="hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Clear editor
              </button>
            </div>
          </div>
        </div>

        {/* Error Display */}
        {queryError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-4 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200"
          >
            <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Query Error</p>
              <p className="font-mono mt-1 break-words">{queryError}</p>
            </div>
          </div>
        )}

        {/* Query Results Table */}
        {queryResult && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {queryResult.rowCount.toLocaleString()} rows
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{queryResult.executionMs} ms</span>
                <span aria-hidden="true">·</span>
                <span>{queryResult.columns.length} columns</span>
                {queryResult.truncated && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-700 dark:text-amber-400 font-semibold">
                      Capped at 500 rows
                    </span>
                  </>
                )}
              </div>

              {queryResult.rows.length > 0 && isVerifiedOwnerUser(user) && (
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Export Result CSV</span>
                </button>
              )}
            </div>

            {queryResult.rows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Query completed successfully with 0 matching rows.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[520px]">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/95 border-b border-slate-200 dark:border-slate-700 z-10">
                    <tr>
                      <th className="py-2 px-3 font-mono text-[10px] text-slate-400 w-10 text-right">
                        #
                      </th>
                      {queryResult.columns.map((col) => {
                        const isNum = isNumericPgType(col.dataType);
                        return (
                          <th
                            key={col.name}
                            className={`py-2 px-3 whitespace-nowrap ${
                              isNum ? 'text-right' : 'text-left'
                            }`}
                          >
                            <div className="font-mono font-bold text-slate-800 dark:text-slate-100">
                              {col.name}
                            </div>
                            <div className="font-mono text-[10px] font-normal text-slate-400">
                              {col.dataType}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {queryResult.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-400 text-right">
                          {rIdx + 1}
                        </td>
                        {queryResult.columns.map((col) => {
                          const isNum = isNumericPgType(col.dataType);
                          const { text, isNull } = formatCellValue(row[col.name]);
                          return (
                            <td
                              key={col.name}
                              title={text}
                              className={`py-2 px-3 font-mono max-w-[320px] truncate ${
                                isNum ? 'text-right' : 'text-left'
                              } ${
                                isNull
                                  ? 'italic text-slate-400'
                                  : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {text}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
