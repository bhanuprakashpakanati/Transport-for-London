import React, { useState } from 'react';
import { TubeLineStatus } from '../types/tfl';
import { PeriodLineMetric } from '../utils/tflSheetAnalytics';
import { getLineConfig, getStatusSeverity, formatRelativeTime } from '../data/tflLineConfigs';
import { StatusBadge } from './TflStatusBadge';
import { Copy, Check, Clock, AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';

interface LineCardProps {
  item: TubeLineStatus;
  now: Date;
  isHistoricalPeriod?: boolean;
  periodLabel?: string;
  periodMetric?: PeriodLineMetric | null;
}

export const LineCard: React.FC<LineCardProps> = ({
  item,
  now,
  isHistoricalPeriod = false,
  periodLabel,
  periodMetric,
}) => {
  const [copied, setCopied] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  const config = getLineConfig(item.line);
  const severity = getStatusSeverity(item.status);
  const hasReason = Boolean(item.reason && item.reason.trim().length > 0);

  const handleCopyReason = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item.reason) return;
    navigator.clipboard.writeText(`${item.line} Line - ${item.status}: ${item.reason}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const updatedDate = item.updated ? new Date(item.updated) : null;
  const isValidDate = updatedDate && !isNaN(updatedDate.getTime());
  const relativeTimeStr = isValidDate ? formatRelativeTime(updatedDate, now) : null;
  const timeStr = isValidDate
    ? updatedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : null;

  // Detect if ticket acceptance note is in the reason text
  const hasTicketAcceptance = hasReason && /tickets? (are being )?accepted/i.test(item.reason);

  return (
    <article
      className={`group relative rounded-xl bg-white dark:bg-slate-900 border transition-all duration-200 shadow-xs hover:shadow-md ${
        severity === 'severe'
          ? 'border-rose-200 dark:border-rose-900/50 ring-1 ring-rose-500/10'
          : severity === 'minor'
          ? 'border-amber-200 dark:border-amber-900/50 ring-1 ring-amber-500/10'
          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      {/* Top / Left accent strip in line's official brand colour */}
      <div
        className="h-1.5 w-full rounded-t-xl"
        style={{ backgroundColor: config.color }}
        aria-hidden="true"
      />

      <div className="p-4 sm:p-5 flex flex-col justify-between gap-3">
        {/* Header row: Line identifier and status badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Visual Line Bullet Indicator */}
            <span
              className="w-3.5 h-3.5 rounded-full shrink-0 ring-2 ring-white dark:ring-slate-900 shadow-xs"
              style={{ backgroundColor: config.color }}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-slate-100 truncate tracking-tight">
                {item.line}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {config.terminalRoute}
              </p>
            </div>
          </div>

          {/* Status Badge */}
          <StatusBadge status={item.status} size="md" />
        </div>

        {/* Reason notice (if present) */}
        {hasReason ? (
          <div
            className={`mt-1 rounded-lg p-3 text-xs sm:text-sm border transition-colors ${
              severity === 'severe'
                ? 'bg-rose-50/80 border-rose-200 text-rose-950 dark:bg-rose-950/30 dark:border-rose-800/60 dark:text-rose-200'
                : 'bg-amber-50/80 border-amber-200 text-amber-950 dark:bg-amber-950/30 dark:border-amber-800/60 dark:text-amber-200'
            }`}
          >
            <div className="flex items-start gap-2">
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  severity === 'severe'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
                aria-hidden="true"
              />
              <div className="flex-1 min-w-0 leading-relaxed">
                <p className={`${!isExpanded && item.reason.length > 160 ? 'line-clamp-3' : ''}`}>
                  {item.reason}
                </p>

                {item.reason.length > 160 && (
                  <button
                    onClick={() => setIsExpanded(!isExpanded)}
                    className="mt-1 text-xs font-semibold inline-flex items-center gap-1 opacity-90 hover:opacity-100 hover:underline cursor-pointer"
                  >
                    {isExpanded ? (
                      <>
                        Show less <ChevronUp className="w-3 h-3" />
                      </>
                    ) : (
                      <>
                        Read full notice <ChevronDown className="w-3 h-3" />
                      </>
                    )}
                  </button>
                )}

                {hasTicketAcceptance && (
                  <div className="mt-2 pt-2 border-t border-rose-200/60 dark:border-rose-800/50 flex items-center gap-1.5 text-xs font-medium opacity-90">
                    <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />
                    <span>Alternative routes & bus acceptance in effect</span>
                  </div>
                )}
              </div>

              {/* Copy Reason Button */}
              <button
                type="button"
                onClick={handleCopyReason}
                className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors shrink-0"
                title="Copy disruption notice"
                aria-label={`Copy disruption notice for ${item.line} line`}
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        ) : severity === 'grey' && isHistoricalPeriod ? (
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
            <span>No snapshots recorded{periodLabel ? ` for ${periodLabel}` : ' in this period'}</span>
          </div>
        ) : isHistoricalPeriod && periodMetric && periodMetric.totalSnapshots > 0 ? (
          <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
            <span className="tabular-nums">
              {periodMetric.goodPercentage}% Good Service across{' '}
              {periodMetric.totalSnapshots.toLocaleString()} snapshot
              {periodMetric.totalSnapshots === 1 ? '' : 's'}
            </span>
          </div>
        ) : (
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
            <span>Normal operating timetable in effect across all branches</span>
          </div>
        )}

        {/* Card Footer: Timestamp and status note */}
        <div className="mt-1 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-1.5 min-w-0">
            <Clock className="w-3.5 h-3.5 opacity-70 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {isHistoricalPeriod ? (
                isValidDate ? (
                  <>
                    Last snapshot{' '}
                    {updatedDate.toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                    })}{' '}
                    {timeStr}
                  </>
                ) : (
                  periodLabel || 'Historical Period'
                )
              ) : (
                <>
                  {timeStr ? `Updated ${timeStr}` : 'Live'}
                  {relativeTimeStr && (
                    <span className="opacity-75"> ({relativeTimeStr})</span>
                  )}
                </>
              )}
            </span>
          </div>

          <span className="text-[11px] font-medium tracking-wide text-slate-400 dark:text-slate-500 uppercase shrink-0">
            {isHistoricalPeriod ? 'Archive' : 'TfL Tube'}
          </span>
        </div>
      </div>
    </article>
  );
};
