import React from 'react';
import { TubeRoundel } from './TflRoundel';

export const LoadingSkeleton: React.FC = () => {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading Tube line status">
      {/* Central Loading Badge */}
      <div className="flex flex-col items-center justify-center py-6 text-center">
        <div className="relative mb-3">
          <TubeRoundel size={52} className="animate-spin-slow" />
          <div className="absolute inset-0 rounded-full border-2 border-slate-300 dark:border-slate-700 animate-ping opacity-25" />
        </div>
        <p className="text-base font-semibold text-slate-800 dark:text-slate-200">
          Connecting to Transport for London Live Feed
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Fetching current line status and disruption reports...
        </p>
      </div>

      {/* Grid of Skeleton Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 9 }).map((_, i) => (
          <div
            key={i}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
          >
            {/* Top color bar placeholder */}
            <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800" />
            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-3.5 h-3.5 rounded-full bg-slate-200 dark:bg-slate-700" />
                  <div className="space-y-1">
                    <div className="h-4 w-24 bg-slate-200 dark:bg-slate-700 rounded-sm" />
                    <div className="h-2.5 w-36 bg-slate-100 dark:bg-slate-800 rounded-sm" />
                  </div>
                </div>
                <div className="h-6 w-20 bg-slate-200 dark:bg-slate-700 rounded-md" />
              </div>
              <div className="h-10 w-full bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
              <div className="h-3 w-32 bg-slate-100 dark:bg-slate-800 rounded-sm pt-2" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
