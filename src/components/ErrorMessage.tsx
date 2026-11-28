import React, { useState } from 'react';
import { AlertTriangle, RefreshCw, WifiOff, ChevronDown, ChevronUp } from 'lucide-react';
import { TubeRoundel } from './TflRoundel';

interface ErrorMessageProps {
  error: string;
  onRetry: () => void;
  isRetrying?: boolean;
}

export const ErrorMessage: React.FC<ErrorMessageProps> = ({
  error,
  onRetry,
  isRetrying = false,
}) => {
  const [showDetails, setShowDetails] = useState(false);
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

  return (
    <div
      role="alert"
      className="max-w-xl mx-auto my-8 p-6 sm:p-8 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 shadow-lg text-center"
    >
      <div className="flex justify-center mb-4">
        <div className="relative">
          <TubeRoundel size={48} />
          <div className="absolute -bottom-1 -right-1 p-1 bg-rose-600 text-white rounded-full">
            {isOffline ? (
              <WifiOff className="w-3.5 h-3.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" />
            )}
          </div>
        </div>
      </div>

      <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 mb-1.5">
        {isOffline ? 'Network Connection Lost' : 'Unable to Fetch Tube Status'}
      </h3>

      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
        {isOffline
          ? 'Your device appears to be offline. Please check your internet connection and try again.'
          : 'We encountered an issue communicating with the London Underground status feed. The service may be momentarily congested or undergoing maintenance.'}
      </p>

      <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
        <button
          type="button"
          onClick={onRetry}
          disabled={isRetrying}
          className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw
            className={`w-4 h-4 ${isRetrying ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isRetrying ? 'Reconnecting...' : 'Try Again Now'}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowDetails(!showDetails)}
          className="w-full sm:w-auto px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <span>{showDetails ? 'Hide Diagnostics' : 'Diagnostic Info'}</span>
          {showDetails ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
        </button>
      </div>

      {showDetails && (
        <div className="mt-5 text-left p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-600 dark:text-slate-400 break-words">
          <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Technical Details:
          </p>
          <p>{error || 'Network request failed or timed out.'}</p>
        </div>
      )}
    </div>
  );
};
