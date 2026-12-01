import React, { useEffect, useMemo, useState } from 'react';
import { TubeLineStatus, TubeStation } from '../types/tfl';
import { getStationColor, normalizeLineName, formatRelativeTime } from '../data/tflLineConfigs';
import { CityMap3D } from './TflCityMap3D';
import {
  Search,
  RefreshCw,
  Clock,
  AlertTriangle,
  Radio,
  X,
  Box,
  Calendar,
} from 'lucide-react';

interface StationsMapProps {
  stations: TubeStation[];
  lines?: TubeLineStatus[];
  updatedAt: string | null;
  isLoading: boolean;
  isBackgroundRefreshing: boolean;
  errorMessage: string | null;
  onRefreshNow: () => void;
  secondsRemaining: number;
  selectedLineFilter?: string;
  onSelectLineFilter?: (line: string) => void;
  activePeriodLabel?: string | null;
  isHistoricalPeriod?: boolean;
  onReturnToLive?: () => void;
}

export const StationsMap: React.FC<StationsMapProps> = ({
  stations,
  lines = [],
  updatedAt,
  isLoading,
  isBackgroundRefreshing,
  errorMessage,
  onRefreshNow,
  secondsRemaining,
  selectedLineFilter: controlledLineFilter,
  onSelectLineFilter: onControlledLineFilterChange,
  activePeriodLabel = null,
  isHistoricalPeriod = false,
  onReturnToLive,
}) => {
  const [internalLineFilter, setInternalLineFilter] = useState<string>('all');
  const selectedLineFilter =
    controlledLineFilter !== undefined ? controlledLineFilter : internalLineFilter;
  const setSelectedLineFilter = (nextLine: string) => {
    if (onControlledLineFilterChange) {
      onControlledLineFilterChange(nextLine);
    } else {
      setInternalLineFilter(nextLine);
    }
  };

  const [flyToStationTrigger, setFlyToStationTrigger] = useState<{
    station: TubeStation;
    seq: number;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedStation, setSelectedStation] = useState<TubeStation | null>(null);
  const [filterCategory, setFilterCategory] = useState<'all' | 'disrupted' | 'good'>('all');
  const [now, setNow] = useState<Date>(new Date());
  const [isSearchFocused, setIsSearchFocused] = useState<boolean>(false);

  // Live timer tick for relative time
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Category-filtered stations (used in 3D City Map so search never hides surrounding city context)
  const categoryFilteredStations = useMemo(() => {
    return stations.filter((st) => {
      const color = getStationColor(st.status);
      if (filterCategory === 'disrupted' && (color.category === 'green' || color.category === 'grey')) {
        return false;
      }
      if (filterCategory === 'good' && color.category !== 'green') {
        return false;
      }
      return true;
    });
  }, [stations, filterCategory]);

  // Keep selectedStation synced when telemetry refreshes or period dates change
  useEffect(() => {
    if (!selectedStation) return;
    const match = stations.find(
      (s) => s.name.toLowerCase() === selectedStation.name.toLowerCase()
    );
    if (
      match &&
      (match.status !== selectedStation.status || match.reason !== selectedStation.reason)
    ) {
      setSelectedStation(match);
    }
  }, [stations, selectedStation]);

  // Search suggestions
  const searchSuggestions = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase().trim();
    return stations
      .filter((s) => s.name.toLowerCase().includes(q) || s.lines.some((l) => l.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [stations, searchQuery]);

  // Fly 3D camera cleanly onto searched station
  const handleSelectStation = (station: TubeStation) => {
    if (
      selectedLineFilter !== 'all' &&
      !(station.lines || []).some(
        (l) => normalizeLineName(l).toLowerCase() === normalizeLineName(selectedLineFilter).toLowerCase()
      )
    ) {
      setSelectedLineFilter('all');
    }
    setSelectedStation(station);
    setSearchQuery(station.name);
    setIsSearchFocused(false);
    setFlyToStationTrigger((prev) => ({
      station,
      seq: (prev?.seq || 0) + 1,
    }));
  };

  const updatedDate = updatedAt ? new Date(updatedAt) : null;
  const isDateValid = updatedDate && !isNaN(updatedDate.getTime());
  const formattedUpdateTime = isDateValid
    ? updatedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'Live';
  const relativeUpdateTime = isDateValid ? formatRelativeTime(updatedDate, now) : 'just now';

  const blockViewerCopy = (e: React.SyntheticEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }
    e.preventDefault();
  };

  return (
    <div
      className="relative w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg select-none"
      onCopy={blockViewerCopy}
      onCut={blockViewerCopy}
      onDragStart={blockViewerCopy}
      onContextMenu={blockViewerCopy}
    >
      {/* Top Header Controls Bar */}
      <div className="p-3 sm:p-4 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 z-20 relative">
        {/* Left: 3D Badge, Title & Last Updated */}
        <div className="flex items-center flex-wrap gap-2.5 sm:gap-3">
          <div className="px-2.5 py-1.5 rounded-lg bg-[#0019A8] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs whitespace-nowrap">
            <Box className="w-3.5 h-3.5" />
            <span>3D City Map</span>
          </div>

          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
            3D London City Transit Map
          </h2>

          {/* Synced Period or Last updated metadata */}
          {isHistoricalPeriod && activePeriodLabel ? (
            <div className="flex items-center gap-1.5 text-xs bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 px-2.5 py-1 rounded-md border border-amber-200 dark:border-amber-800/70">
              <Calendar className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="font-semibold truncate max-w-[210px]">{activePeriodLabel}</span>
              {selectedLineFilter !== 'all' && (
                <span className="text-[11px] opacity-80">· {selectedLineFilter}</span>
              )}
              {onReturnToLive && (
                <button
                  type="button"
                  onClick={onReturnToLive}
                  className="ml-1 px-1.5 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold transition-colors cursor-pointer shrink-0"
                  title="Switch Map back to real-time live feed"
                >
                  Back to Live
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-md border border-slate-200/80 dark:border-slate-700/80">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  Last updated:{' '}
                  <strong className="font-semibold text-slate-900 dark:text-slate-100">
                    {formattedUpdateTime}
                  </strong>{' '}
                  <span className="opacity-70">({relativeUpdateTime})</span>
                </span>
              </div>

              {/* Auto-refresh countdown */}
              <div
                className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1 rounded-md border border-slate-200/60 dark:border-slate-700/60"
                title="Auto-refreshes every 60s without resetting camera or map"
              >
                <Radio className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span className="tabular-nums">Refreshes in {secondsRemaining}s</span>
              </div>
            </>
          )}
        </div>

        {/* Right: Search Box, Status Filter & Refresh */}
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          {/* Station search box */}
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Search station (e.g. Waterloo)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setTimeout(() => setIsSearchFocused(false), 150)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchSuggestions.length > 0) {
                  e.preventDefault();
                  handleSelectStation(searchSuggestions[0]);
                }
              }}
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0019A8] dark:focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Clear station search"
              >
                <X className="w-3 h-3" />
              </button>
            )}

            {/* Suggestions */}
            {isSearchFocused && searchSuggestions.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl z-50 overflow-hidden max-h-60 overflow-y-auto">
                {searchSuggestions.map((st) => {
                  const color = getStationColor(st.status);
                  return (
                    <button
                      key={st.name}
                      type="button"
                      onMouseDown={() => handleSelectStation(st)}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800/60 last:border-0 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 shadow-xs"
                          style={{ backgroundColor: color.fillColor }}
                        />
                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {st.name}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                        {st.lines.length} lines
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Station Health Filter */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg text-xs font-semibold">
            {(['all', 'disrupted', 'good'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCategory(cat)}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  filterCategory === cat
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {cat === 'all' ? 'All' : cat === 'disrupted' ? 'Delayed' : 'Good'}
              </button>
            ))}
          </div>

          {/* Refresh Now Button */}
          <button
            type="button"
            onClick={onRefreshNow}
            disabled={isBackgroundRefreshing || isLoading}
            className="px-3 py-1.5 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white font-medium text-xs inline-flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-60 cursor-pointer shrink-0"
            title="Refresh station data now"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isBackgroundRefreshing ? 'animate-spin' : ''}`}
            />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Primary Viewport: 3D London City Transit Map */}
      <CityMap3D
        stations={categoryFilteredStations}
        lines={lines}
        selectedStation={selectedStation}
        onSelectStation={setSelectedStation}
        selectedLineFilter={selectedLineFilter}
        onSelectLineFilter={setSelectedLineFilter}
        flyToStationTrigger={flyToStationTrigger}
        refreshSignal={updatedAt}
      />

      {/* Shared Loading Overlay */}
      {isLoading && stations.length === 0 && (
        <div className="absolute inset-0 z-30 bg-slate-950/80 flex flex-col items-center justify-center p-6 text-center text-white">
          <RefreshCw className="w-8 h-8 text-sky-400 animate-spin mb-3" />
          <h3 className="font-bold text-base">
            Building 3D London City Transit Map...
          </h3>
          <p className="text-xs text-slate-300 mt-1 max-w-xs">
            Loading 3D London buildings, Thames corridors, and live TfL station telemetry.
          </p>
        </div>
      )}

      {errorMessage && (
        <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/50 border-t border-amber-200 dark:border-amber-800 text-xs flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Remote Station Feed Notice:</strong> {errorMessage}
            </span>
          </div>
          <button
            type="button"
            onClick={onRefreshNow}
            className="px-2.5 py-1 rounded bg-[#0019A8] text-white font-semibold text-[11px] hover:bg-[#001489] transition-colors cursor-pointer"
          >
            Retry Remote Feed
          </button>
        </div>
      )}
    </div>
  );
};
