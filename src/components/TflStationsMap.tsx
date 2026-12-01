import React, { useEffect, useRef, useState, useMemo } from 'react';
import { TubeLineStatus, TubeStation } from '../types/tfl';
import { getStationColor, getLineConfig, normalizeLineName, formatRelativeTime } from '../data/tflLineConfigs';
import { CityMap3D } from './TflCityMap3D';
import {
  Search,
  RefreshCw,
  Clock,
  Layers,
  AlertTriangle,
  Radio,
  X,
  ZoomIn,
  ZoomOut,
  Crosshair,
  Compass,
  Box,
  Sliders,
  Map as MapIcon,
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

// Basemap tile definitions
const BASEMAP_TILES = {
  osm: {
    name: '3D Classic',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  },
  dark: {
    name: '3D Dark Cyber',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attribution: '&copy; <a href="https://carto.com/">CARTO</a>',
  },
  light: {
    name: '3D Modern Light',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; <a href="https://carto.com/">CARTO</a>',
  },
};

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
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const tileLayerRef = useRef<any>(null);
  const markersLayerRef = useRef<any>(null);
  const stationMarkersMapRef = useRef<Map<string, any>>(new Map());

  // Primary Map Mode Switcher: WebGL 3D Isometric Cutaway vs Leaflet Street Map
  const [mapMode, setMapMode] = useState<'cutaway' | 'leaflet'>('cutaway');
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

  // Leaflet 3D Perspective Viewport state
  const [is3DMode, setIs3DMode] = useState<boolean>(true);
  const [pitch, setPitch] = useState<number>(48); // tilt angle in degrees
  const [bearing, setBearing] = useState<number>(-6); // rotation angle in degrees
  const [show3DControls, setShow3DControls] = useState<boolean>(false);
  const [activeBasemap, setActiveBasemap] = useState<'osm' | 'dark' | 'light'>('osm');

  // Search and filter state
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

  // Revalidate Leaflet container dimensions whenever switching to Street Map mode
  useEffect(() => {
    if (mapMode === 'leaflet' && mapInstanceRef.current) {
      const timer = setTimeout(() => {
        mapInstanceRef.current?.invalidateSize();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [mapMode]);

  // Category-filtered stations (used in 3D Cutaway so search never hides surrounding city context)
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

  // Search + category + active line filtered stations (used for Leaflet pins)
  const filteredStations = useMemo(() => {
    return categoryFilteredStations.filter((st) => {
      if (selectedLineFilter !== 'all') {
        const normTarget = normalizeLineName(selectedLineFilter).toLowerCase();
        const servesLine = (st.lines || []).some(
          (l) => normalizeLineName(l).toLowerCase() === normTarget
        );
        if (!servesLine) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = st.name.toLowerCase().includes(q);
        const matchesLine = st.lines.some((l) => l.toLowerCase().includes(q));
        return matchesName || matchesLine;
      }
      return true;
    });
  }, [categoryFilteredStations, selectedLineFilter, searchQuery]);

  // Search suggestions
  const searchSuggestions = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase().trim();
    return stations
      .filter((s) => s.name.toLowerCase().includes(q) || s.lines.some((l) => l.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [stations, searchQuery]);

  // Status counts for legend
  const counts = useMemo(() => {
    return stations.reduce(
      (acc, s) => {
        const c = getStationColor(s.status).category;
        acc[c] = (acc[c] || 0) + 1;
        return acc;
      },
      { green: 0, amber: 0, red: 0, grey: 0 }
    );
  }, [stations]);

  // Initialize Leaflet Map
  useEffect(() => {
    const L = (window as any).L;
    if (!L || !mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      // Centered on London (lat 51.5074, lon -0.1278) at zoom 11
      const map = L.map(mapContainerRef.current, {
        center: [51.5074, -0.1278],
        zoom: 11,
        zoomControl: false,
      });

      const tileConfig = BASEMAP_TILES[activeBasemap];
      const tileLayer = L.tileLayer(tileConfig.url, {
        attribution: tileConfig.attribution,
        maxZoom: 19,
      }).addTo(map);

      tileLayerRef.current = tileLayer;
      markersLayerRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
    }
  }, []);

  // Update tile layer if basemap changes
  useEffect(() => {
    const L = (window as any).L;
    const map = mapInstanceRef.current;
    if (!L || !map || !tileLayerRef.current) return;

    map.removeLayer(tileLayerRef.current);
    const tileConfig = BASEMAP_TILES[activeBasemap];
    const newTileLayer = L.tileLayer(tileConfig.url, {
      attribution: tileConfig.attribution,
      maxZoom: 19,
    }).addTo(map);

    tileLayerRef.current = newTileLayer;
    newTileLayer.bringToBack();
  }, [activeBasemap]);

  // Render 3D Volumetric Station Markers
  useEffect(() => {
    const L = (window as any).L;
    const layer = markersLayerRef.current;
    if (!L || !layer) return;

    layer.clearLayers();
    stationMarkersMapRef.current.clear();

    filteredStations.forEach((station) => {
      const color = getStationColor(station.status);
      const isDisrupted = color.category === 'amber' || color.category === 'red';
      const hasMultipleLines = station.lines && station.lines.length > 1;

      // Color category class for 3D sphere
      const pinClass =
        color.category === 'green'
          ? 'pin-green'
          : color.category === 'amber'
          ? 'pin-amber'
          : color.category === 'red'
          ? 'pin-red'
          : 'pin-grey';

      // 3D Volumetric HTML Marker
      const custom3dHtml = `
        <div class="station-pin-3d-container group" title="${station.name}: ${station.status}">
          ${isDisrupted ? '<div class="station-radar-pulse bg-rose-500/40"></div>' : ''}
          <div class="station-ground-shadow"></div>
          <div class="station-pin-stem"></div>
          <div class="station-pin-head ${pinClass}">
            <div class="w-1.5 h-1.5 rounded-full bg-white/70 shadow-xs"></div>
            ${
              hasMultipleLines
                ? `<div class="station-pin-badge">${station.lines.length}</div>`
                : ''
            }
          </div>
        </div>
      `;

      const customIcon = L.divIcon({
        className: 'leaflet-3d-station-marker',
        html: custom3dHtml,
        iconSize: [32, 42],
        iconAnchor: [16, 42],
        popupAnchor: [0, -44],
      });

      const marker = L.marker([station.lat, station.lon], {
        icon: customIcon,
      });

      // Construct 3D Popup Content
      const lineBadgesHtml = station.lines
        .map((lId) => {
          const norm = normalizeLineName(lId);
          const lineCfg = getLineConfig(norm);
          return `<span style="background-color: ${lineCfg.color}; color: ${lineCfg.textColor}; font-size: 10px; font-weight: 700; padding: 2.5px 7px; border-radius: 5px; display: inline-block; margin-right: 4px; margin-bottom: 4px; box-shadow: 0 1px 2px rgba(0,0,0,0.2);">${norm}</span>`;
        })
        .join('');

      const statusBadgeHtml = `
        <span style="background-color: ${color.fillColor}25; color: ${color.borderColor}; border: 1.5px solid ${color.borderColor}60; font-size: 11px; font-weight: 800; padding: 2px 9px; border-radius: 5px; display: inline-block;">
          ${station.status || 'Good Service'}
        </span>
      `;

      const reasonHtml = station.reason
        ? `<div style="margin-top: 9px; font-size: 11.5px; line-height: 1.45; color: #991b1b; background-color: #fef2f2; border: 1px solid #fecaca; padding: 7px 9px; border-radius: 7px; box-shadow: inset 0 1px 2px rgba(0,0,0,0.05);">
            ${station.reason}
           </div>`
        : '';

      const popupContent = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; min-width: 220px; max-width: 290px; padding: 12px 14px;">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
            <div style="font-size: 14.5px; font-weight: 800; color: #0f172a; letter-spacing: -0.01em;">
              ${station.name}
            </div>
          </div>
          <div style="margin-bottom: 10px;">
            ${statusBadgeHtml}
          </div>
          <div style="font-size: 10.5px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 5px;">
            Lines Connected:
          </div>
          <div style="display: flex; flex-wrap: wrap; margin-bottom: 4px;">
            ${lineBadgesHtml}
          </div>
          ${reasonHtml}
        </div>
      `;

      marker.bindPopup(popupContent, {
        closeButton: true,
        className: 'tfl-3d-popup',
      });

      marker.on('click', () => {
        setSelectedStation(station);
      });

      marker.addTo(layer);
      stationMarkersMapRef.current.set(station.name.toLowerCase(), marker);
    });
  }, [filteredStations]);

  // Center map (3D Cutaway or Leaflet) on station match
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

    const map = mapInstanceRef.current;
    if (map) {
      map.flyTo([station.lat, station.lon], 14, {
        animate: true,
        duration: 1.2,
      });

      const marker = stationMarkersMapRef.current.get(station.name.toLowerCase());
      if (marker) {
        setTimeout(() => {
          marker.openPopup();
        }, 800);
      }
    }
  };

  // Reset to London center (lat 51.5074, lon -0.1278, zoom 11)
  const handleResetCenter = () => {
    const map = mapInstanceRef.current;
    if (map) {
      map.flyTo([51.5074, -0.1278], 11, { animate: true });
    }
  };

  const handleZoomIn = () => mapInstanceRef.current?.zoomIn();
  const handleZoomOut = () => mapInstanceRef.current?.zoomOut();

  // 3D Angle presets
  const handleSet3DPreset = (targetPitch: number, targetBearing: number) => {
    setIs3DMode(targetPitch > 0);
    setPitch(targetPitch);
    setBearing(targetBearing);
  };

  const updatedDate = updatedAt ? new Date(updatedAt) : null;
  const isDateValid = updatedDate && !isNaN(updatedDate.getTime());
  const formattedUpdateTime = isDateValid
    ? updatedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'Live';
  const relativeUpdateTime = isDateValid ? formatRelativeTime(updatedDate, now) : 'just now';

  // Dynamic CSS 3D transformation matrix
  const currentPitch = is3DMode ? pitch : 0;
  const currentBearing = is3DMode ? bearing : 0;
  const mapTransformStyle = {
    transform: `rotateX(${currentPitch}deg) rotateZ(${currentBearing}deg)`,
  };

  return (
    <div className="relative w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg">
      {/* Top Header Controls Bar */}
      <div className="p-3 sm:p-4 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 z-20 relative">
        {/* Left: Mode Switcher, Title & Last Updated */}
        <div className="flex items-center flex-wrap gap-2.5 sm:gap-3">
          {/* Mode Switcher: 3D Cutaway vs Street Map */}
          <div
            role="group"
            aria-label="Map view mode"
            className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-xs font-semibold"
          >
            <button
              type="button"
              onClick={() => setMapMode('cutaway')}
              className={`px-2.5 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                mapMode === 'cutaway'
                  ? 'bg-[#0019A8] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>3D City Map</span>
            </button>
            <button
              type="button"
              onClick={() => setMapMode('leaflet')}
              className={`px-2.5 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                mapMode === 'leaflet'
                  ? 'bg-[#0019A8] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Street Map</span>
            </button>
          </div>

          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
            {mapMode === 'cutaway' ? '3D London City Transit Map' : 'London Underground Map'}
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

        {/* Right: Search Box, Status Filter, Mode-Specific Controls, Refresh */}
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          {/* Shared station search box */}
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

          {/* Leaflet-only 3D Perspective Presets & Sliders */}
          {mapMode === 'leaflet' && (
            <>
              <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => handleSet3DPreset(50, -8)}
                  className={`px-2.5 py-1 rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                    is3DMode && pitch >= 45
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                  title="3D Tilt Angle (50°)"
                >
                  <Box className="w-3 h-3" />
                  <span>Tilt</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSet3DPreset(0, 0)}
                  className={`px-2 py-1 rounded-md transition-all cursor-pointer ${
                    !is3DMode
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                  title="2D Top-Down View"
                >
                  <span>2D</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShow3DControls(!show3DControls)}
                className={`p-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                  show3DControls
                    ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-700 text-blue-600 dark:text-blue-400'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
                title="Fine-tune Map Pitch and Style"
              >
                <Sliders className="w-3.5 h-3.5" />
              </button>
            </>
          )}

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

      {/* Leaflet Parameters Fine-tune Drawer (when in Street Map mode and opened) */}
      {mapMode === 'leaflet' && show3DControls && (
        <div className="p-3 sm:p-4 bg-slate-50/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs z-10 relative">
          <div className="flex items-center gap-4 flex-wrap">
            {/* Pitch slider */}
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Tilt Pitch: {pitch}°
              </span>
              <input
                type="range"
                min="0"
                max="65"
                value={pitch}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setPitch(val);
                  setIs3DMode(val > 0);
                }}
                className="w-24 sm:w-32 accent-blue-600 cursor-pointer"
              />
            </div>

            {/* Bearing rotation slider */}
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Rotation: {bearing}°
              </span>
              <input
                type="range"
                min="-30"
                max="30"
                value={bearing}
                onChange={(e) => setBearing(Number(e.target.value))}
                className="w-24 sm:w-32 accent-blue-600 cursor-pointer"
              />
            </div>

            {/* Basemap Switcher */}
            <div className="flex items-center gap-1.5 border-l border-slate-200 dark:border-slate-700 pl-3">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Style:</span>
              <button
                type="button"
                onClick={() => setActiveBasemap('osm')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  activeBasemap === 'osm'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                Classic
              </button>
              <button
                type="button"
                onClick={() => setActiveBasemap('dark')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  activeBasemap === 'dark'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                Voyager
              </button>
              <button
                type="button"
                onClick={() => setActiveBasemap('light')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  activeBasemap === 'light'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                Modern Light
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setPitch(48);
              setBearing(-6);
              setIs3DMode(true);
            }}
            className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Reset Tilt Defaults
          </button>
        </div>
      )}

      {/* Viewport 1: 3D London City Transit Map */}
      {mapMode === 'cutaway' && (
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
      )}

      {/* Viewport 2: Leaflet Street Map (kept mounted when hidden so zoom/pan state is preserved) */}
      <div
        className={`map-3d-stage relative w-full h-[640px] sm:h-[700px] bg-slate-900 ${
          mapMode === 'leaflet' ? 'block' : 'hidden'
        }`}
      >
        {/* Horizon atmospheric depth fog overlay (gives realism when tilted) */}
        {is3DMode && <div className="map-3d-horizon-fog pointer-events-none" />}

        {/* 3D Transform Canvas Wrapper */}
        <div
          className="map-3d-canvas w-full h-full"
          style={mapTransformStyle}
        >
          {/* Leaflet DOM Element */}
          <div ref={mapContainerRef} className="w-full h-full z-0" />
        </div>

        {/* Loading Overlay */}
        {isLoading && stations.length === 0 && (
          <div className="absolute inset-0 z-20 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center">
            <RefreshCw className="w-8 h-8 text-[#0019A8] dark:text-blue-400 animate-spin mb-3" />
            <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
              Generating 3D London Tube Map...
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
              Extruding station pins and calculating 3D perspective telemetry across London.
            </p>
          </div>
        )}

        {/* Friendly Error Banner */}
        {errorMessage && (
          <div className="absolute top-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-md z-30 p-3.5 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-amber-300 dark:border-amber-700 shadow-xl text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  Remote Station Feed Notice
                </p>
                <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                  {errorMessage}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onRefreshNow}
                    className="px-2.5 py-1 rounded bg-[#0019A8] text-white font-semibold text-[11px] hover:bg-[#001489] transition-colors cursor-pointer"
                  >
                    Retry Remote Feed
                  </button>
                  <span className="text-[11px] text-slate-400">
                    Showing 3D live station markers
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Left Floating Controls (Leaflet Mode): Recenter London, 3D Toggle, Zoom In, Zoom Out */}
        <div className="absolute top-4 left-4 z-20 flex flex-col gap-1.5 shadow-xl rounded-lg overflow-hidden bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={handleResetCenter}
            className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            title="Recenter on Central London"
            aria-label="Recenter on Central London"
          >
            <Crosshair className="w-4 h-4" />
          </button>
          <div className="h-px bg-slate-200 dark:bg-slate-800" />
          <button
            type="button"
            onClick={() => handleSet3DPreset(is3DMode ? 0 : 50, is3DMode ? 0 : -8)}
            className={`p-2 transition-colors cursor-pointer ${
              is3DMode
                ? 'bg-blue-600 text-white'
                : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
            title={is3DMode ? 'Switch to 2D Flat View' : 'Switch to 3D Perspective View'}
            aria-label="Toggle 3D View"
          >
            <Compass className="w-4 h-4" />
          </button>
          <div className="h-px bg-slate-200 dark:bg-slate-800" />
          <button
            type="button"
            onClick={handleZoomIn}
            className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            title="Zoom In"
            aria-label="Zoom In"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            title="Zoom Out"
            aria-label="Zoom Out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
        </div>

        {/* Leaflet Legend in Corner with Counts */}
        <div className="absolute bottom-4 right-4 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-3 sm:p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl text-xs min-w-[215px]">
          <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
            <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400" />
              <span>Station Status Legend</span>
            </span>
            <span className="text-[10px] text-slate-400 font-medium tabular-nums">
              {filteredStations.length} pins
            </span>
          </div>

          <div className="space-y-1.5">
            {/* Green */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full pin-green shadow-xs" />
                <span className="text-slate-700 dark:text-slate-300 font-medium">Good Service</span>
              </div>
              <span className="font-bold text-slate-600 dark:text-slate-400 text-[11px] tabular-nums">{counts.green}</span>
            </div>

            {/* Amber */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full pin-amber shadow-xs" />
                <span className="text-slate-700 dark:text-slate-300 font-medium">Minor Delays / Part</span>
              </div>
              <span className="font-bold text-slate-600 dark:text-slate-400 text-[11px] tabular-nums">{counts.amber}</span>
            </div>

            {/* Red */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full pin-red shadow-xs" />
                <span className="text-slate-700 dark:text-slate-300 font-medium">Severe Delays / Closed</span>
              </div>
              <span className="font-bold text-slate-600 dark:text-slate-400 text-[11px] tabular-nums">{counts.red}</span>
            </div>

            {/* Grey */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full pin-grey shadow-xs" />
                <span className="text-slate-700 dark:text-slate-300 font-medium">Unknown</span>
              </div>
              <span className="font-bold text-slate-600 dark:text-slate-400 text-[11px] tabular-nums">{counts.grey}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Shared Loading Overlay & Remote Station Feed Notice across both modes */}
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
