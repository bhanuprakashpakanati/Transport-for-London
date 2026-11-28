import React from 'react';
import { TubeLineStatus } from '../types/tfl';
import { getStatusSeverity } from '../data/tflLineConfigs';
import { CheckCircle2, AlertTriangle, AlertCircle, Filter, Search } from 'lucide-react';

interface NetworkStatsProps {
  lines: TubeLineStatus[];
  filter: 'all' | 'disrupted' | 'good';
  onFilterChange: (f: 'all' | 'disrupted' | 'good') => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  sortByDisruptedFirst: boolean;
  onToggleSort: () => void;
}

export const NetworkStats: React.FC<NetworkStatsProps> = ({
  lines,
  filter,
  onFilterChange,
  searchQuery,
  onSearchChange,
  sortByDisruptedFirst,
  onToggleSort,
}) => {
  const stats = lines.reduce(
    (acc, curr) => {
      const sev = getStatusSeverity(curr.status);
      if (sev === 'good') acc.good++;
      else if (sev === 'minor') acc.minor++;
      else acc.severe++;
      return acc;
    },
    { good: 0, minor: 0, severe: 0 }
  );

  const total = lines.length;
  const disruptedCount = stats.minor + stats.severe;
  const disruptedLines = lines.filter((l) => getStatusSeverity(l.status) !== 'good');

  return (
    <div className="space-y-4">
      {/* KPI Cards Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Good Service KPI */}
        <div className="p-3.5 sm:p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between shadow-xs">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Good Service</span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                {stats.good}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                of {total} lines
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        {/* Minor Delays KPI */}
        <div className="p-3.5 sm:p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between shadow-xs">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Minor Delays</span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                {stats.minor}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                affected
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <AlertCircle className="w-5 h-5" />
          </div>
        </div>

        {/* Severe / Closures KPI */}
        <div className="p-3.5 sm:p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between shadow-xs">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Severe / Suspended</span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                {stats.severe}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                critical
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-full bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 flex items-center justify-center text-rose-600 dark:text-rose-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Disruption Alert Notice (if disruptions present) */}
      {disruptedCount > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start sm:items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>Network Disruptions Reported:</strong> Attention on{' '}
              {disruptedLines.map((d) => d.line).join(', ')}.
            </span>
          </div>
          <button
            onClick={() => onFilterChange(filter === 'disrupted' ? 'all' : 'disrupted')}
            className="text-xs font-semibold text-amber-900 dark:text-amber-300 hover:underline cursor-pointer inline-flex items-center gap-1 ml-auto"
          >
            {filter === 'disrupted' ? 'Show all lines' : 'View disrupted lines only'}
          </button>
        </div>
      )}

      {/* Control Bar: Filters, Search & Sort */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
        {/* Filter Segmented Control */}
        <div
          role="tablist"
          className="flex items-center p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg text-xs font-medium self-start sm:self-auto overflow-x-auto max-w-full"
        >
          <button
            role="tab"
            aria-selected={filter === 'all'}
            onClick={() => onFilterChange('all')}
            className={`px-3 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap ${
              filter === 'all'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            All Lines ({total})
          </button>
          <button
            role="tab"
            aria-selected={filter === 'disrupted'}
            onClick={() => onFilterChange('disrupted')}
            className={`px-3 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              filter === 'disrupted'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Disrupted ({disruptedCount})
            {disruptedCount > 0 && (
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
            )}
          </button>
          <button
            role="tab"
            aria-selected={filter === 'good'}
            onClick={() => onFilterChange('good')}
            className={`px-3 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap ${
              filter === 'good'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Good Service ({stats.good})
          </button>
        </div>

        {/* Search & Sort Actions */}
        <div className="flex items-center gap-2">
          {/* Search Box */}
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Search line name..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0019A8] dark:focus:ring-blue-500 transition-all"
            />
          </div>

          {/* Sort Toggle */}
          <button
            type="button"
            onClick={onToggleSort}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
              sortByDisruptedFirst
                ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-[#0019A8] dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
            title="Sort lines: Disrupted first vs Alphabetical"
          >
            <Filter className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {sortByDisruptedFirst ? 'Disrupted First' : 'Standard Order'}
            </span>
            <span className="sm:hidden">
              {sortByDisruptedFirst ? 'Priority' : 'Order'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
