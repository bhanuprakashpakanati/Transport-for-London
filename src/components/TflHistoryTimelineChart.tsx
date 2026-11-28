import React, { useState } from 'react';
import { TubeHistoryItem } from '../types/tfl';
import { getLineConfig, getStatusSeverity } from '../data/tflLineConfigs';
import { StatusBadge } from './TflStatusBadge';
import { formatDayLabel } from '../data/tflSampleHistory';
import { Clock, AlertTriangle, CheckCircle2, Info } from 'lucide-react';

interface HistoryTimelineChartProps {
  line: string;
  date: string;
  snapshots: TubeHistoryItem[];
}

export const HistoryTimelineChart: React.FC<HistoryTimelineChartProps> = ({
  line,
  date,
  snapshots,
}) => {
  const [selectedSnapshot, setSelectedSnapshot] = useState<TubeHistoryItem | null>(null);

  const config = getLineConfig(line);

  // Sort snapshots chronologically by timestamp
  const sortedSnapshots = [...snapshots].sort((a, b) => {
    return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
  });

  const total = sortedSnapshots.length;
  const goodCount = sortedSnapshots.filter(
    (s) => getStatusSeverity(s.status) === 'good'
  ).length;
  const goodPercent = total > 0 ? Math.round((goodCount / total) * 100) : 100;

  const disruptions = sortedSnapshots.filter(
    (s) => getStatusSeverity(s.status) !== 'good'
  );

  // Format time helper
  const getTimeString = (isoString: string) => {
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) {
        // Fallback for simple "HH:MM"
        return isoString.includes('T') ? isoString.split('T')[1].slice(0, 5) : isoString;
      }
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return isoString;
    }
  };

  const activeSnapshot = selectedSnapshot || sortedSnapshots[sortedSnapshots.length - 1];

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
      {/* Top Brand Stripe */}
      <div
        className="h-1.5 w-full"
        style={{ backgroundColor: config.color }}
        aria-hidden="true"
      />

      <div className="p-4 sm:p-6 space-y-5">
        {/* Header summary */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="w-4 h-4 rounded-full shrink-0 shadow-xs ring-2 ring-white dark:ring-slate-900"
              style={{ backgroundColor: config.color }}
              aria-hidden="true"
            />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {line} Line Daily Timeline
                </h3>
                <span className="text-xs px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-medium">
                  {formatDayLabel(date)}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {config.terminalRoute}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <div className="text-right">
              <span className="text-slate-500 dark:text-slate-400">Good Service Rate</span>
              <p
                className={`font-bold text-base ${
                  goodPercent >= 90
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : goodPercent >= 70
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {goodPercent}%
              </p>
            </div>
            <div className="text-right border-l border-slate-200 dark:border-slate-800 pl-4">
              <span className="text-slate-500 dark:text-slate-400">Total Snapshots</span>
              <p className="font-bold text-base text-slate-900 dark:text-slate-100">
                {total}
              </p>
            </div>
          </div>
        </div>

        {/* Timeline Bar Chart */}
        <div>
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
            <span>Status Timeline across the day</span>
            <span className="text-[11px] text-slate-400">Click or hover any block</span>
          </div>

          {/* Continuous Timeline Strip */}
          <div className="relative">
            <div className="h-10 w-full rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 flex gap-0.5 p-1 border border-slate-200/80 dark:border-slate-700/80">
              {sortedSnapshots.map((item, idx) => {
                const sev = getStatusSeverity(item.status);
                const isSelected = activeSnapshot === item;

                // Color code matches live view: green for Good Service, amber for minor, red for severe/closure, grey for unknown
                const bgClass =
                  sev === 'good'
                    ? 'bg-emerald-500 hover:bg-emerald-400'
                    : sev === 'minor'
                    ? 'bg-amber-500 hover:bg-amber-400'
                    : sev === 'grey'
                    ? 'bg-slate-400 hover:bg-slate-300'
                    : 'bg-rose-500 hover:bg-rose-400';

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedSnapshot(item)}
                    onMouseEnter={() => setSelectedSnapshot(item)}
                    className={`flex-1 h-full rounded-xs transition-all cursor-pointer ${bgClass} ${
                      isSelected
                        ? 'ring-2 ring-slate-900 dark:ring-white scale-y-110 z-10'
                        : 'opacity-90 hover:opacity-100'
                    }`}
                    title={`${getTimeString(item.timestamp)}: ${item.status}`}
                    aria-label={`${getTimeString(item.timestamp)}: ${item.status}`}
                  />
                );
              })}
            </div>

            {/* Time ticks indicator */}
            <div className="flex justify-between text-[11px] text-slate-400 dark:text-slate-500 mt-1.5 px-1 font-mono">
              <span>{sortedSnapshots[0] ? getTimeString(sortedSnapshots[0].timestamp) : '06:00'}</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>
                {sortedSnapshots[total - 1]
                  ? getTimeString(sortedSnapshots[total - 1].timestamp)
                  : '23:59'}
              </span>
            </div>
          </div>
        </div>

        {/* Selected Snapshot Inspector Callout */}
        {activeSnapshot && (
          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 transition-all">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 font-mono">
                  Recorded at {getTimeString(activeSnapshot.timestamp)}
                </span>
              </div>
              <StatusBadge status={activeSnapshot.status} size="sm" />
            </div>

            {activeSnapshot.reason ? (
              <div className="mt-2 text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 p-2.5 rounded-md border border-slate-200/80 dark:border-slate-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{activeSnapshot.reason}</span>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                <span>Good service was running normally on all branches.</span>
              </p>
            )}
          </div>
        )}

        {/* Disruption incidents summary if any occurred */}
        {disruptions.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-amber-500" />
              <span>Recorded Incident Log for {line} Line ({disruptions.length})</span>
            </h4>
            <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1 text-xs">
              {disruptions.slice(0, 5).map((d, i) => (
                <div
                  key={i}
                  onClick={() => setSelectedSnapshot(d)}
                  className="p-2 rounded-md bg-slate-50 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {getTimeString(d.timestamp)}
                    </span>
                    <span className="truncate text-slate-700 dark:text-slate-300">
                      {d.reason || d.status}
                    </span>
                  </div>
                  <StatusBadge status={d.status} size="sm" showIcon={false} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
