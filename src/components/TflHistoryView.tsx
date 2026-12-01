import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  DisruptionEventItem,
  StatusSheetSnapshot,
  TimeframeMode,
  TubeHistoryItem,
} from '../types/tfl';
import { getLineConfig, STANDARD_TUBE_LINES } from '../data/tflLineConfigs';
import { useAuth } from '../context/AuthContext';
import { isVerifiedOwnerUser } from '../lib/firebase';
import { StatusBadge } from './TflStatusBadge';
import { HistoryTimelineChart } from './TflHistoryTimelineChart';
import { TubeRoundel } from './TflRoundel';
import {
  buildLineTimelineSnapshots,
  computeHourlyProfile,
  computeLinePerformanceSummaries,
  computeTrendBuckets,
  computeWeekdayProfile,
  convertHistoryItemsToStatusSnapshots,
  extractAvailablePeriods,
  formatPeriodDisplayLabel,
  getIsoWeekDateRangeLabel,
  matchesTimeframe,
  parseSheetCsvText,
  TimeframeSelection,
} from '../utils/tflSheetAnalytics';
import {
  Calendar,
  Clock,
  RefreshCw,
  Sparkles,
  ChevronRight,
  TrendingUp,
  AlertCircle,
  Upload,
  Download,
  Filter,
  Activity,
  AlertTriangle,
  CheckCircle2,
  Search,
  Layers,
  Timer,
  X,
} from 'lucide-react';

interface HistoryViewProps {
  historyData: TubeHistoryItem[];
  statusSnapshots?: StatusSheetSnapshot[];
  disruptionEvents?: DisruptionEventItem[];
  isLoading: boolean;
  errorMessage?: string | null;
  onRefresh: () => void;
  onLoadSampleData?: () => void;
  onImportSheetData?: (snapshots: StatusSheetSnapshot[], disruptions: DisruptionEventItem[]) => void;
  isUsingSampleData?: boolean;
  secondsRemaining?: number;
  lastSyncedAt?: Date | null;
  timeframeSelection?: TimeframeSelection;
  onTimeframeSelectionChange?: (next: TimeframeSelection, activateSync?: boolean) => void;
  selectedLine?: string;
  onSelectedLineChange?: (line: string, activateSync?: boolean) => void;
  isPeriodFilterActive?: boolean;
  onReturnToLive?: () => void;
}

const TIMEFRAME_TABS: { id: TimeframeMode; label: string }[] = [
  { id: 'day', label: 'Exact Day' },
  { id: 'week', label: 'Weekly' },
  { id: 'month', label: 'Monthly' },
  { id: 'quarter', label: 'Quarterly' },
  { id: 'year', label: 'Yearly' },
  { id: 'custom', label: 'Custom Dates' },
];

function formatDuration(mins: number | null | undefined): string {
  if (mins === null || mins === undefined) return '—';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function escapeCsvCell(val: string | number | null | undefined): string {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  historyData,
  statusSnapshots = [],
  disruptionEvents = [],
  isLoading,
  errorMessage,
  onRefresh,
  onLoadSampleData,
  onImportSheetData,
  isUsingSampleData = false,
  secondsRemaining,
  lastSyncedAt,
  timeframeSelection: controlledTimeframeSelection,
  onTimeframeSelectionChange,
  selectedLine: controlledSelectedLine,
  onSelectedLineChange,
  isPeriodFilterActive = false,
  onReturnToLive,
}) => {
  const { user } = useAuth();
  const isOwner = isVerifiedOwnerUser(user);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  // Use rich Status sheet snapshots when available, otherwise derive from historyData
  const effectiveSnapshots = useMemo<StatusSheetSnapshot[]>(() => {
    if (statusSnapshots.length > 0 && !isUsingSampleData) {
      return statusSnapshots;
    }
    if (historyData.length > 0) {
      const derived = convertHistoryItemsToStatusSnapshots(historyData);
      if (statusSnapshots.length > 0) {
        // Merge in case local/imported snapshots exist
        const map = new Map<string, StatusSheetSnapshot>();
        derived.forEach((s) => map.set(s.snapshotId, s));
        statusSnapshots.forEach((s) => map.set(s.snapshotId, s));
        return Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
      }
      return derived;
    }
    return statusSnapshots;
  }, [statusSnapshots, historyData, isUsingSampleData]);

  // Extract available days/weeks/months/quarters/years/lines from Status + Disruptions
  const availablePeriods = useMemo(
    () => extractAvailablePeriods(effectiveSnapshots, disruptionEvents),
    [effectiveSnapshots, disruptionEvents]
  );

  // Internal fallback filter state (used only when uncontrolled)
  const [internalSelection, setInternalSelection] = useState<TimeframeSelection>({
    mode: 'day',
    day: '',
    week: '',
    month: '',
    quarter: '',
    year: '',
    customStart: '',
    customEnd: '',
  });
  const [internalLine, setInternalLine] = useState<string>('all');

  const timeframeSelection = controlledTimeframeSelection ?? internalSelection;
  const timeframeMode = timeframeSelection.mode;
  const selectedDay = timeframeSelection.day;
  const selectedWeek = timeframeSelection.week;
  const selectedMonth = timeframeSelection.month;
  const selectedQuarter = timeframeSelection.quarter;
  const selectedYear = timeframeSelection.year;
  const customStart = timeframeSelection.customStart;
  const customEnd = timeframeSelection.customEnd;
  const selectedLine = controlledSelectedLine ?? internalLine;

  const updateSelection = (patch: Partial<TimeframeSelection>, activateSync: boolean = true) => {
    const next = { ...timeframeSelection, ...patch };
    if (onTimeframeSelectionChange) {
      onTimeframeSelectionChange(next, activateSync);
    } else {
      setInternalSelection(next);
    }
  };

  const setTimeframeMode = (mode: TimeframeMode) => updateSelection({ mode }, true);
  const setSelectedDay = (day: string) => updateSelection({ day }, true);
  const setSelectedWeek = (week: string) => updateSelection({ week }, true);
  const setSelectedMonth = (month: string) => updateSelection({ month }, true);
  const setSelectedQuarter = (quarter: string) => updateSelection({ quarter }, true);
  const setSelectedYear = (year: string) => updateSelection({ year }, true);
  const setCustomStart = (customStartVal: string) => updateSelection({ customStart: customStartVal }, true);
  const setCustomEnd = (customEndVal: string) => updateSelection({ customEnd: customEndVal }, true);

  const setSelectedLine = (line: string) => {
    if (onSelectedLineChange) {
      onSelectedLineChange(line, true);
    } else {
      setInternalLine(line);
    }
  };

  // Timeline inspection line when viewing all lines on a single day
  const [timelineFocusLine, setTimelineFocusLine] = useState<string>('Bakerloo');

  // Disruption event log filters
  const [disruptionEventFilter, setDisruptionEventFilter] = useState<
    'all' | 'started' | 'changed' | 'resolved'
  >('all');
  const [disruptionSearch, setDisruptionSearch] = useState<string>('');
  const [hoveredBucketKey, setHoveredBucketKey] = useState<string | null>(null);

  // Initialize defaults once available periods arrive ONLY when uncontrolled
  useEffect(() => {
    if (controlledTimeframeSelection) return;
    setInternalSelection((prev) => {
      const next = { ...prev };
      let changed = false;
      if (availablePeriods.days.length > 0) {
        if (!next.day || (!availablePeriods.days.includes(next.day) && next.mode !== 'day')) {
          next.day = availablePeriods.days[0];
          changed = true;
        }
        if (!next.customStart) {
          next.customStart = availablePeriods.days[availablePeriods.days.length - 1];
          changed = true;
        }
        if (!next.customEnd) {
          next.customEnd = availablePeriods.days[0];
          changed = true;
        }
      }
      if (availablePeriods.weeks.length > 0 && !next.week) {
        next.week = availablePeriods.weeks[0];
        changed = true;
      }
      if (availablePeriods.months.length > 0 && !next.month) {
        next.month = availablePeriods.months[0];
        changed = true;
      }
      if (availablePeriods.quarters.length > 0 && !next.quarter) {
        next.quarter = availablePeriods.quarters[0];
        changed = true;
      }
      if (availablePeriods.years.length > 0 && !next.year) {
        next.year = availablePeriods.years[0];
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [availablePeriods, controlledTimeframeSelection]);

  // Filtered Status snapshots & Disruption events by selected timeframe
  const filteredSnapshots = useMemo(
    () => effectiveSnapshots.filter((s) => matchesTimeframe(s, timeframeSelection)),
    [effectiveSnapshots, timeframeSelection]
  );

  const filteredDisruptionsByPeriod = useMemo(
    () => disruptionEvents.filter((d) => matchesTimeframe(d, timeframeSelection)),
    [disruptionEvents, timeframeSelection]
  );

  // Line performance summaries (combining Status snapshots + Disruptions events)
  const lineSummaries = useMemo(
    () =>
      computeLinePerformanceSummaries(
        filteredSnapshots,
        filteredDisruptionsByPeriod,
        [...STANDARD_TUBE_LINES]
      ),
    [filteredSnapshots, filteredDisruptionsByPeriod]
  );

  // Ensure timelineFocusLine stays synced with selectedLine or first disrupted line
  useEffect(() => {
    if (selectedLine !== 'all') {
      setTimelineFocusLine(selectedLine);
    } else if (lineSummaries.length > 0) {
      const stillExists = lineSummaries.some((l) => l.line === timelineFocusLine);
      if (!stillExists) {
        setTimelineFocusLine(lineSummaries[0].line);
      }
    }
  }, [selectedLine, lineSummaries, timelineFocusLine]);

  // Overall KPI metrics for current scope (All Lines vs Particular Line)
  const kpiMetrics = useMemo(() => {
    const targetSummaries =
      selectedLine === 'all'
        ? lineSummaries
        : lineSummaries.filter((l) => l.line === selectedLine);

    const totalChecks = targetSummaries.reduce((acc, l) => acc + l.totalSnapshots, 0);
    const totalGood = targetSummaries.reduce((acc, l) => acc + l.goodCount, 0);
    const totalMinor = targetSummaries.reduce((acc, l) => acc + l.minorCount, 0);
    const totalSevere = targetSummaries.reduce((acc, l) => acc + l.severeCount, 0);

    const goodPct = totalChecks > 0 ? Math.round((totalGood / totalChecks) * 1000) / 10 : 100;
    const minorPct = totalChecks > 0 ? Math.round((totalMinor / totalChecks) * 1000) / 10 : 0;
    const severePct = totalChecks > 0 ? Math.round((totalSevere / totalChecks) * 1000) / 10 : 0;

    const scopedDisruptions =
      selectedLine === 'all'
        ? filteredDisruptionsByPeriod
        : filteredDisruptionsByPeriod.filter((d) => d.line === selectedLine);

    const startedCount = scopedDisruptions.filter((d) => d.event === 'started').length;
    const changedCount = scopedDisruptions.filter((d) => d.event === 'changed').length;
    const resolvedWithDuration = scopedDisruptions.filter(
      (d) => d.event === 'resolved' && typeof d.durationMinutes === 'number'
    );
    const avgDurationMinutes =
      resolvedWithDuration.length > 0
        ? Math.round(
            resolvedWithDuration.reduce((s, d) => s + (d.durationMinutes || 0), 0) /
              resolvedWithDuration.length
          )
        : null;

    const worstLine = lineSummaries[0] || null;
    const bestLine = lineSummaries.length > 0 ? lineSummaries[lineSummaries.length - 1] : null;

    return {
      snapshotRowCount: filteredSnapshots.length,
      totalChecks,
      goodPct,
      minorPct,
      severePct,
      totalDisruptionEvents: scopedDisruptions.length,
      startedCount,
      changedCount,
      resolvedCount: scopedDisruptions.filter((d) => d.event === 'resolved').length,
      avgDurationMinutes,
      worstLine,
      bestLine,
      singleSummary: selectedLine !== 'all' ? targetSummaries[0] || null : null,
    };
  }, [lineSummaries, selectedLine, filteredDisruptionsByPeriod, filteredSnapshots.length]);

  // Trend chart buckets
  const trendBuckets = useMemo(
    () =>
      computeTrendBuckets(
        filteredSnapshots,
        filteredDisruptionsByPeriod,
        timeframeMode,
        selectedLine
      ),
    [filteredSnapshots, filteredDisruptionsByPeriod, timeframeMode, selectedLine]
  );

  // Hourly & Weekday reliability profiles
  const hourlyProfile = useMemo(
    () => computeHourlyProfile(filteredSnapshots, selectedLine),
    [filteredSnapshots, selectedLine]
  );

  const weekdayProfile = useMemo(
    () => computeWeekdayProfile(filteredSnapshots, filteredDisruptionsByPeriod, selectedLine),
    [filteredSnapshots, filteredDisruptionsByPeriod, selectedLine]
  );

  // Single-day / focused line timeline snapshots enriched with Disruptions reasons
  const focusedTimelineSnapshots = useMemo(() => {
    const activeLine = selectedLine === 'all' ? timelineFocusLine : selectedLine;
    return buildLineTimelineSnapshots(
      filteredSnapshots,
      filteredDisruptionsByPeriod,
      activeLine
    );
  }, [filteredSnapshots, filteredDisruptionsByPeriod, selectedLine, timelineFocusLine]);

  // Filtered Disruptions Event Log table
  const visibleDisruptions = useMemo(() => {
    const q = disruptionSearch.toLowerCase().trim();
    return [...filteredDisruptionsByPeriod]
      .filter((d) => {
        if (selectedLine !== 'all' && d.line !== selectedLine) return false;
        if (disruptionEventFilter !== 'all' && d.event !== disruptionEventFilter) return false;
        if (q) {
          const hay = `${d.line} ${d.status} ${d.reason} ${d.closureText} ${d.snapshotId} ${d.disruptionCategory}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.timestampMs - a.timestampMs);
  }, [filteredDisruptionsByPeriod, selectedLine, disruptionEventFilter, disruptionSearch]);

  const activeHoveredBucket = useMemo(() => {
    if (hoveredBucketKey) {
      return trendBuckets.find((b) => b.key === hoveredBucketKey) || null;
    }
    return trendBuckets.length > 0 ? trendBuckets[trendBuckets.length - 1] : null;
  }, [trendBuckets, hoveredBucketKey]);

  const periodDisplayLabel = useMemo(
    () => formatPeriodDisplayLabel(timeframeSelection),
    [timeframeSelection]
  );

  // Handle CSV file upload matching attached sheet / Status CSV / Disruptions CSV
  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSheetCsvText(text);
      if (parsed.snapshots.length === 0 && parsed.disruptions.length === 0) {
        setImportNotice('No valid Status or Disruptions rows were found in that CSV file.');
      } else {
        onImportSheetData?.(parsed.snapshots, parsed.disruptions);
        setImportNotice(
          `Imported ${parsed.rowCount} CSV rows (${parsed.snapshots.length} status snapshots, ${parsed.disruptions.length} disruption events) from "${file.name}".`
        );
      }
    } catch {
      setImportNotice('Could not read the selected CSV file.');
    } finally {
      e.target.value = '';
    }
  };

  // Export filtered performance summary + disruption log as CSV (verified owner only)
  const handleExportPerformanceCsv = () => {
    if (!isOwner) {
      setImportNotice('Owner Google Sign-In is required to export performance CSV archives.');
      return;
    }
    const headers = [
      'Period',
      'Line',
      'Total Snapshots',
      'Good Service %',
      'Minor Delays %',
      'Severe / Closure %',
      'Disruption Events',
      'Started Events',
      'Resolved Events',
      'Avg Resolution (mins)',
      'Most Common Non-Good Status',
      'Latest Reason',
    ];
    const rowsToExport =
      selectedLine === 'all'
        ? lineSummaries
        : lineSummaries.filter((s) => s.line === selectedLine);

    const linesCsv = [
      headers.join(','),
      ...rowsToExport.map((s) =>
        [
          escapeCsvCell(periodDisplayLabel),
          escapeCsvCell(s.line),
          s.totalSnapshots,
          s.goodPercentage,
          s.minorPercentage,
          s.severePercentage,
          s.disruptionEventsCount,
          s.startedEventsCount,
          s.resolvedEventsCount,
          s.avgIncidentMinutes ?? '',
          escapeCsvCell(s.mostCommonNonGoodStatus || 'None'),
          escapeCsvCell(s.latestReason),
        ].join(',')
      ),
    ];

    const blob = new Blob([linesCsv.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tfl-performance-${timeframeMode}-${selectedLine === 'all' ? 'all-lines' : selectedLine.toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Empty state if completely unpopulated
  if (!isLoading && effectiveSnapshots.length === 0 && disruptionEvents.length === 0) {
    return (
      <div className="max-w-xl mx-auto my-12 p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm text-center">
        <div className="flex justify-center mb-4">
          <TubeRoundel size={48} />
        </div>
        <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 mb-2">
          No Sheet History Available Yet
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
          Performance snapshots from the <strong>Status</strong> and <strong>Disruptions</strong> pages will appear here automatically, or you can import a CSV export from your spreadsheet.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={onRefresh}
            className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white font-medium text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Check for Updates</span>
          </button>

          {onImportSheetData && isOwner && (
            <button
              type="button"
              onClick={() => {
                if (!isOwner) {
                  setImportNotice('Owner Google Sign-In is required to import spreadsheet CSV data.');
                  return;
                }
                fileInputRef.current?.click();
              }}
              className="w-full sm:w-auto px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Sheet CSV</span>
            </button>
          )}

          {onLoadSampleData && (
            <button
              type="button"
              onClick={onLoadSampleData}
              className="w-full sm:w-auto px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Preview 7-Day Demo</span>
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={handleCsvUpload}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={handleCsvUpload}
      />

      {/* Notices */}
      {errorMessage && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Archive Notice:</strong> {errorMessage}. Showing last saved Status & Disruptions records.
            </span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="font-semibold underline hover:opacity-80 cursor-pointer"
          >
            Retry update
          </button>
        </div>
      )}

      {importNotice && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{importNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setImportNotice(null)}
            className="p-1 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isUsingSampleData && (
        <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>
              <strong>Demo Archive Mode:</strong> Displaying simulated 7-day snapshots. Click Check Live Sheet to load Status & Disruptions feeds.
            </span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="font-semibold underline hover:opacity-80 cursor-pointer"
          >
            Check Live Sheet
          </button>
        </div>
      )}

      {/* Multi-Timeframe & Line Performance Filter Workbench */}
      <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              <Calendar className="w-4 h-4 text-[#0019A8] dark:text-blue-400" />
              <span>Line Performance & Disruptions Explorer</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Powered by <strong>Status</strong> ({effectiveSnapshots.length.toLocaleString()} snapshots) &{' '}
              <strong>Disruptions</strong> ({disruptionEvents.length.toLocaleString()} transition events) across{' '}
              {availablePeriods.days.length} recorded day{availablePeriods.days.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {typeof secondsRemaining === 'number' && (
              <span
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 text-[11px] font-semibold inline-flex items-center gap-1.5"
                title={
                  lastSyncedAt
                    ? `Last sheet sync: ${lastSyncedAt.toLocaleTimeString()}`
                    : 'Live sheet sync active'
                }
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Live Sheet Sync · {secondsRemaining}s</span>
              </span>
            )}
            {onImportSheetData && isOwner && (
              <button
                type="button"
                onClick={() => {
                  if (!isOwner) {
                    setImportNotice('Owner Google Sign-In is required to import spreadsheet CSV data.');
                    return;
                  }
                  fileInputRef.current?.click();
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import Sheet CSV</span>
              </button>
            )}
            {isOwner && (
              <button
                type="button"
                onClick={handleExportPerformanceCsv}
                disabled={lineSummaries.length === 0}
                title="Export summary CSV (Owner authorized)"
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            )}
          </div>
        </div>

        {/* Timeframe Mode Selector */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Timeframe granularity">
            {TIMEFRAME_TABS.map((tab) => {
              const active = timeframeMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTimeframeMode(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0019A8] text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Line Scope Selector */}
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <label htmlFor="analytics-line-select" className="text-xs font-semibold text-slate-600 dark:text-slate-400 shrink-0">
              Line:
            </label>
            <select
              id="analytics-line-select"
              value={selectedLine}
              onChange={(e) => setSelectedLine(e.target.value)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0019A8] cursor-pointer"
            >
              <option value="all">All Lines (Network Overview)</option>
              {availablePeriods.lines.map((lineName) => (
                <option key={lineName} value={lineName}>
                  {lineName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Dynamic Period / Date Pickers */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {timeframeMode === 'day' && (
            <>
              <div className="flex items-center gap-2">
                <label htmlFor="exact-day-input" className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Exact Date:
                </label>
                <input
                  id="exact-day-input"
                  type="date"
                  value={selectedDay}
                  onChange={(e) => setSelectedDay(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
              {availablePeriods.days.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full">
                  {availablePeriods.days.slice(0, 10).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSelectedDay(d)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        selectedDay === d
                          ? 'bg-blue-100 dark:bg-blue-900/50 text-[#0019A8] dark:text-blue-300 border border-blue-300 dark:border-blue-700'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {timeframeMode === 'week' && (
            <div className="flex items-center gap-2 flex-wrap">
              <label htmlFor="week-select" className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Select Week:
              </label>
              <select
                id="week-select"
                value={selectedWeek}
                onChange={(e) => setSelectedWeek(e.target.value)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                {availablePeriods.weeks.map((w) => (
                  <option key={w} value={w}>
                    {w} ({getIsoWeekDateRangeLabel(w)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {timeframeMode === 'month' && (
            <div className="flex items-center gap-2 flex-wrap">
              <label htmlFor="month-input" className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Select Month:
              </label>
              <input
                id="month-input"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
              {availablePeriods.months.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSelectedMonth(m)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    selectedMonth === m
                      ? 'bg-blue-100 dark:bg-blue-900/50 text-[#0019A8] dark:text-blue-300 border border-blue-300 dark:border-blue-700'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          )}

          {timeframeMode === 'quarter' && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Select Quarter:
              </span>
              {availablePeriods.quarters.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setSelectedQuarter(q)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    selectedQuarter === q
                      ? 'bg-blue-100 dark:bg-blue-900/50 text-[#0019A8] dark:text-blue-300 border border-blue-300 dark:border-blue-700'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                  }`}
                >
                  {q.replace('-', ' · ')}
                </button>
              ))}
            </div>
          )}

          {timeframeMode === 'year' && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Select Year:
              </span>
              {availablePeriods.years.map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setSelectedYear(y)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    selectedYear === y
                      ? 'bg-blue-100 dark:bg-blue-900/50 text-[#0019A8] dark:text-blue-300 border border-blue-300 dark:border-blue-700'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
          )}

          {timeframeMode === 'custom' && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <label htmlFor="custom-start" className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  From:
                </label>
                <input
                  id="custom-start"
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <label htmlFor="custom-end" className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  To:
                </label>
                <input
                  id="custom-end"
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          <div className="ml-auto flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400 font-medium">
            <span>
              Scope: <strong className="text-slate-800 dark:text-slate-200">{periodDisplayLabel}</strong> ·{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {selectedLine === 'all' ? 'All 11 Lines' : `${selectedLine} Line`}
              </strong>
            </span>
            {onTimeframeSelectionChange && (
              isPeriodFilterActive ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70 text-[11px] font-semibold">
                  <span>Synced to Status & Map</span>
                  {onReturnToLive && (
                    <button
                      type="button"
                      onClick={onReturnToLive}
                      className="underline hover:opacity-80 cursor-pointer ml-0.5"
                    >
                      Reset to Live
                    </button>
                  )}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => updateSelection({}, true)}
                  className="px-2.5 py-1 rounded-md bg-[#0019A8]/10 hover:bg-[#0019A8]/15 text-[#0019A8] dark:text-blue-300 border border-[#0019A8]/20 dark:border-blue-500/30 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  Apply to Status & Map
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Empty matching range check */}
      {filteredSnapshots.length === 0 && filteredDisruptionsByPeriod.length === 0 ? (
        <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            No records found for {periodDisplayLabel}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Recorded dates currently cover{' '}
            {availablePeriods.days.length > 0
              ? `${availablePeriods.days[availablePeriods.days.length - 1]} to ${availablePeriods.days[0]}`
              : 'no recorded dates yet'}
            . Try selecting one of those dates or import a historical CSV sheet.
          </p>
        </div>
      ) : (
        <>
          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* KPI 1: Good Service Reliability */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
                <span>Good Service Rate</span>
                <Activity className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={`text-2xl font-extrabold ${
                    kpiMetrics.goodPct >= 90
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : kpiMetrics.goodPct >= 70
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {kpiMetrics.goodPct}%
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Minor {kpiMetrics.minorPct}% · Severe {kpiMetrics.severePct}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                <div className="bg-emerald-500 h-full" style={{ width: `${kpiMetrics.goodPct}%` }} />
                <div className="bg-amber-500 h-full" style={{ width: `${kpiMetrics.minorPct}%` }} />
                <div className="bg-rose-500 h-full" style={{ width: `${kpiMetrics.severePct}%` }} />
              </div>
            </div>

            {/* KPI 2: Status Snapshots */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
                <span>Status Checks (Status Page)</span>
                <Layers className="w-4 h-4 text-[#0019A8] dark:text-blue-400" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">
                {kpiMetrics.totalChecks.toLocaleString()}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Across {kpiMetrics.snapshotRowCount.toLocaleString()} network snapshots in period
              </p>
            </div>

            {/* KPI 3: Disruptions Events & Avg Resolution */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
                <span>Disruption Events</span>
                <AlertTriangle className="w-4 h-4 text-amber-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">
                  {kpiMetrics.totalDisruptionEvents}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {kpiMetrics.startedCount} started · {kpiMetrics.resolvedCount} resolved
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Timer className="w-3 h-3 text-slate-400" />
                <span>
                  Avg resolved duration:{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {formatDuration(kpiMetrics.avgDurationMinutes)}
                  </strong>
                </span>
              </p>
            </div>

            {/* KPI 4: Network Leaders / Single-Line Issue */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
              {selectedLine === 'all' ? (
                <>
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
                    <span>Best & Most Affected</span>
                    <TrendingUp className="w-4 h-4 text-purple-500" />
                  </div>
                  {kpiMetrics.worstLine && kpiMetrics.bestLine ? (
                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Top reliability:</span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          {kpiMetrics.bestLine.line} ({kpiMetrics.bestLine.goodPercentage}%)
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Most disrupted:</span>
                        <span className="font-bold text-rose-700 dark:text-rose-400">
                          {kpiMetrics.worstLine.line} ({kpiMetrics.worstLine.goodPercentage}%)
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">Insufficient data</p>
                  )}
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
                    <span>Top Non-Good Status</span>
                    <TrendingUp className="w-4 h-4 text-purple-500" />
                  </div>
                  {kpiMetrics.singleSummary?.mostCommonNonGoodStatus ? (
                    <div className="space-y-1">
                      <StatusBadge
                        status={kpiMetrics.singleSummary.mostCommonNonGoodStatus}
                        size="sm"
                      />
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {kpiMetrics.singleSummary.mostCommonNonGoodCount} snapshots in period
                      </p>
                    </div>
                  ) : (
                    <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      100% Good Service recorded
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Adaptive Performance Trend Bar Chart */}
          {trendBuckets.length > 0 && (
            <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                    {timeframeMode === 'day'
                      ? 'Hourly Service Reliability (London Time)'
                      : timeframeMode === 'year'
                      ? 'Monthly Service Reliability Trend'
                      : 'Daily Service Reliability Trend'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Proportion of snapshots in Good Service (green), Minor Delays/Part Closure (amber), and Severe/Suspended (rose)
                  </p>
                </div>
                {activeHoveredBucket && (
                  <div className="text-xs px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-medium text-slate-700 dark:text-slate-300">
                    <strong>{activeHoveredBucket.label}</strong>: {activeHoveredBucket.goodPercentage}% Good ·{' '}
                    {activeHoveredBucket.totalSnapshots} checks · {activeHoveredBucket.disruptionCount} disruption events
                  </div>
                )}
              </div>

              <div className="overflow-x-auto pb-1">
                <div className="min-w-[420px] flex items-end gap-1.5 h-44 pt-4 px-1">
                  {trendBuckets.map((bucket) => {
                    const isFocused = activeHoveredBucket?.key === bucket.key;
                    return (
                      <button
                        key={bucket.key}
                        type="button"
                        onMouseEnter={() => setHoveredBucketKey(bucket.key)}
                        onClick={() => setHoveredBucketKey(bucket.key)}
                        className={`flex-1 min-w-[26px] h-full flex flex-col items-center justify-end gap-1.5 group cursor-pointer focus:outline-none`}
                        title={`${bucket.label}: ${bucket.goodPercentage}% Good (${bucket.totalSnapshots} checks)`}
                      >
                        <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                          {Math.round(bucket.goodPercentage)}%
                        </span>
                        <div
                          className={`w-full max-w-[34px] h-28 rounded-md overflow-hidden bg-slate-100 dark:bg-slate-800 flex flex-col-reverse border transition-all ${
                            isFocused
                              ? 'border-[#0019A8] dark:border-blue-400 ring-2 ring-[#0019A8]/20'
                              : 'border-slate-200/70 dark:border-slate-700/70'
                          }`}
                        >
                          <div
                            className="w-full bg-emerald-500 transition-all"
                            style={{ height: `${bucket.goodPercentage}%` }}
                          />
                          <div
                            className="w-full bg-amber-500 transition-all"
                            style={{ height: `${bucket.minorPercentage}%` }}
                          />
                          <div
                            className="w-full bg-rose-500 transition-all"
                            style={{ height: `${bucket.severePercentage}%` }}
                          />
                        </div>
                        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {bucket.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Performance Table across all lines (combining Status & Disruptions pages) */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Line-by-Line Performance Matrix</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Aggregated from <strong>Status</strong> snapshots and <strong>Disruptions</strong> events for{' '}
                  {periodDisplayLabel}. Click any line to isolate its metrics & disruption log.
                </p>
              </div>
              {selectedLine !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedLine('all')}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Show All Lines
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4 sm:px-6">Tube Line</th>
                    <th className="py-3 px-4">Good Service %</th>
                    <th className="py-3 px-4 hidden md:table-cell">Minor / Severe</th>
                    <th className="py-3 px-4 hidden lg:table-cell">Checks</th>
                    <th className="py-3 px-4">Disruptions</th>
                    <th className="py-3 px-4 hidden sm:table-cell">Avg Duration</th>
                    <th className="py-3 px-4">Top Non-Good Status</th>
                    <th className="py-3 px-4 text-right">Focus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lineSummaries.map((summary) => {
                    const config = getLineConfig(summary.line);
                    const isFocused =
                      selectedLine === summary.line ||
                      (selectedLine === 'all' && timelineFocusLine === summary.line);

                    const percentColorClass =
                      summary.goodPercentage >= 90
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : summary.goodPercentage >= 70
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-rose-700 dark:text-rose-300';

                    return (
                      <tr
                        key={summary.line}
                        onClick={() => {
                          setTimelineFocusLine(summary.line);
                          setSelectedLine(selectedLine === summary.line ? 'all' : summary.line);
                        }}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer ${
                          selectedLine === summary.line ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                        }`}
                      >
                        <td className="py-3 px-4 sm:px-6">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-3.5 h-3.5 rounded-full shrink-0 shadow-xs"
                              style={{ backgroundColor: config.color }}
                              aria-hidden="true"
                            />
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {summary.line}
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <span className={`font-bold ${percentColorClass}`}>
                              {summary.goodPercentage}%
                            </span>
                            <div className="hidden sm:flex w-20 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                              <div
                                className="h-full bg-emerald-500"
                                style={{ width: `${summary.goodPercentage}%` }}
                              />
                              <div
                                className="h-full bg-amber-500"
                                style={{ width: `${summary.minorPercentage}%` }}
                              />
                              <div
                                className="h-full bg-rose-500"
                                style={{ width: `${summary.severePercentage}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4 hidden md:table-cell text-xs">
                          <span className="text-amber-600 dark:text-amber-400 font-semibold">
                            {summary.minorPercentage}%
                          </span>
                          <span className="text-slate-400 mx-1">/</span>
                          <span className="text-rose-600 dark:text-rose-400 font-semibold">
                            {summary.severePercentage}%
                          </span>
                        </td>

                        <td className="py-3 px-4 hidden lg:table-cell text-slate-500 dark:text-slate-400">
                          {summary.totalSnapshots.toLocaleString()}
                        </td>

                        <td className="py-3 px-4">
                          {summary.disruptionEventsCount > 0 ? (
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {summary.disruptionEventsCount}{' '}
                              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                ({summary.startedEventsCount} start)
                              </span>
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">0</span>
                          )}
                        </td>

                        <td className="py-3 px-4 hidden sm:table-cell text-slate-600 dark:text-slate-300 font-mono text-xs">
                          {formatDuration(summary.avgIncidentMinutes)}
                        </td>

                        <td className="py-3 px-4">
                          {summary.mostCommonNonGoodStatus ? (
                            <div className="flex items-center gap-2">
                              <StatusBadge status={summary.mostCommonNonGoodStatus} size="sm" />
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-500 italic">
                              100% Good Service
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTimelineFocusLine(summary.line);
                              setSelectedLine(selectedLine === summary.line ? 'all' : summary.line);
                            }}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                              selectedLine === summary.line
                                ? 'bg-[#0019A8] text-white'
                                : isFocused
                                ? 'bg-blue-50 dark:bg-blue-950 text-[#0019A8] dark:text-blue-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            <span>{selectedLine === summary.line ? 'Filtered' : 'Inspect'}</span>
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Exact-Day Detailed Line Timeline Chart (matched with Disruptions reasons) */}
          {timeframeMode === 'day' && focusedTimelineSnapshots.length > 0 && (
            <HistoryTimelineChart
              line={selectedLine === 'all' ? timelineFocusLine : selectedLine}
              date={selectedDay || focusedTimelineSnapshots[0].date}
              snapshots={focusedTimelineSnapshots}
            />
          )}

          {/* Hour-of-Day (hour_london) & Day-of-Week (weekday) Breakdown from Status sheet */}
          {(hourlyProfile.length > 0 || weekdayProfile.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Hourly Profile */}
              {hourlyProfile.length > 0 && (
                <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#0019A8] dark:text-blue-400" />
                      <span>Reliability by Hour (London Time)</span>
                    </h3>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      hour_london field
                    </span>
                  </div>
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {hourlyProfile.map((h) => (
                      <div key={h.hour} className="flex items-center gap-2.5 text-xs">
                        <span className="w-11 font-mono text-slate-500 dark:text-slate-400 shrink-0">
                          {h.label}
                        </span>
                        <div className="flex-1 h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                          <div
                            className="h-full bg-emerald-500"
                            style={{ width: `${(h.good / h.total) * 100}%` }}
                          />
                          <div
                            className="h-full bg-amber-500"
                            style={{ width: `${(h.minor / h.total) * 100}%` }}
                          />
                          <div
                            className="h-full bg-rose-500"
                            style={{ width: `${(h.severe / h.total) * 100}%` }}
                          />
                        </div>
                        <span className="w-12 text-right font-bold text-slate-700 dark:text-slate-200">
                          {h.goodPercentage}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Weekday Profile */}
              {weekdayProfile.length > 0 && (
                <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      <span>Reliability by Weekday</span>
                    </h3>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      weekday field
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {weekdayProfile.map((w) => (
                      <div key={w.weekday} className="flex items-center gap-3 text-xs">
                        <span className="w-20 font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                          {w.weekday}
                        </span>
                        <div className="flex-1 h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full ${
                              w.goodPercentage >= 90
                                ? 'bg-emerald-500'
                                : w.goodPercentage >= 70
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                            }`}
                            style={{ width: `${w.goodPercentage}%` }}
                          />
                        </div>
                        <span className="w-10 text-right font-bold text-slate-800 dark:text-slate-100">
                          {w.goodPercentage}%
                        </span>
                        <span className="w-20 text-right text-[11px] text-slate-500 dark:text-slate-400">
                          {w.disruptionCount} events
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Disruptions Page Event Log */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500" />
                  <span>Disruptions Transition Log (Disruptions Page)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Showing {visibleDisruptions.length} disruption transition{visibleDisruptions.length === 1 ? '' : 's'} (started, changed, resolved) with severity codes, categories, and reasons
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={disruptionSearch}
                    onChange={(e) => setDisruptionSearch(e.target.value)}
                    placeholder="Search reason, line, ID..."
                    className="pl-8 pr-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0019A8]"
                  />
                </div>

                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg text-xs font-semibold">
                  {(['all', 'started', 'changed', 'resolved'] as const).map((evtType) => (
                    <button
                      key={evtType}
                      type="button"
                      onClick={() => setDisruptionEventFilter(evtType)}
                      className={`px-2.5 py-1 rounded-md capitalize transition-colors cursor-pointer ${
                        disruptionEventFilter === evtType
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {evtType}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {visibleDisruptions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No disruption transitions match the selected date range and filter criteria.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700 text-[11px] font-semibold uppercase tracking-wider z-10">
                    <tr>
                      <th className="py-2.5 px-4">London Time</th>
                      <th className="py-2.5 px-4">Line</th>
                      <th className="py-2.5 px-4">Event</th>
                      <th className="py-2.5 px-4">Status & Code</th>
                      <th className="py-2.5 px-4">Category</th>
                      <th className="py-2.5 px-4 min-w-[260px]">Reason / Closure Text</th>
                      <th className="py-2.5 px-4 hidden md:table-cell">Duration / Snapshot</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleDisruptions.slice(0, 150).map((d) => {
                      const cfg = getLineConfig(d.line);
                      const eventBadgeClass =
                        d.event === 'started'
                          ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
                          : d.event === 'resolved'
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30';

                      return (
                        <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                          <td className="py-2.5 px-4 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                            <div>{d.dateLondon}</div>
                            <div className="text-[11px] text-slate-400">{d.timeLondon}</div>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: cfg.color }}
                              />
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {d.line}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold uppercase tracking-wide ${eventBadgeClass}`}
                            >
                              {d.event}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <StatusBadge status={d.status} size="sm" showIcon={false} />
                              {d.severityCode !== null && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                  #{d.severityCode}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-400">
                            {d.disruptionCategory || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300 leading-relaxed">
                            {d.reason || d.disruptionDescription || (
                              <span className="text-slate-400 italic">Service restored to normal</span>
                            )}
                            {d.closureText && (
                              <div className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                                Closure: {d.closureText}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 hidden md:table-cell font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {d.durationMinutes ? (
                              <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                Lasted {formatDuration(d.durationMinutes)}
                              </div>
                            ) : null}
                            <div>ID: {d.snapshotId}</div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
