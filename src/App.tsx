/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  TubeLineStatus,
  TubeHistoryItem,
  TubeStation,
  TubeMapResponse,
  StatusSheetSnapshot,
  DisruptionEventItem,
} from './types/tfl';
import {
  TUBE_API_URL,
  TUBE_HISTORY_URL,
  TUBE_MAP_URL,
  TUBE_STATUS_SHEET_URL,
  TUBE_DISRUPTIONS_SHEET_URL,
  STANDARD_TUBE_LINES,
  getStatusSeverity,
  formatRelativeTime,
  normalizeLineName,
} from './data/tflLineConfigs';
import {
  TimeframeSelection,
  buildPeriodLineStatuses,
  convertHistoryItemsToStatusSnapshots,
  extractAvailablePeriods,
  normalizeStatusSheetRows,
  normalizeDisruptionRows,
} from './utils/tflSheetAnalytics';
import { generateRealisticSampleHistory } from './data/tflSampleHistory';
import { deriveStationsFromLines } from './data/tflStations';
import { TubeRoundel } from './components/TflRoundel';
import { LineCard } from './components/TflLineCard';
import { NetworkStats } from './components/TflNetworkStats';
import { LoadingSkeleton } from './components/LoadingSkeleton';
import { ErrorMessage } from './components/ErrorMessage';
import { HistoryView } from './components/TflHistoryView';
import { StationsMap } from './components/TflStationsMap';
import { TubeChatAgent } from './components/TflChatAgent';
import { LondonTrainLogo } from './components/TflTrainLogo';
import {
  AnalyticsHubView,
  type AnalyticsHubPayload,
  type HubSection,
} from './components/TflAnalyticsHub';
import { TflProjectGuide, type GuideViewMode } from './components/TflProjectGuide';
import { useAuth } from './context/AuthContext';
import {
  RefreshCw,
  Clock,
  LayoutGrid,
  List,
  Moon,
  Sun,
  ShieldCheck,
  Radio,
  Share2,
  History as HistoryIcon,
  Activity,
  MapPin,
  AlertCircle,
  Calendar,
  BarChart3,
  BookOpen,
  LogIn,
  LogOut,
} from 'lucide-react';

const LIVE_MAP_REFRESH_SECONDS = 60; // 60 seconds
const HISTORY_REFRESH_SECONDS = 60; // 60 seconds - matches live sheet 1-minute updates
const LOCAL_HISTORY_STORAGE_KEY = 'tfl_tube_live_history_v1';

function getLocalStoredHistory(): TubeHistoryItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item) => {
            const line = String(item.line || item.name || item.id || '').trim();
            const ts = String(item.timestamp || item.fetchedAt || item.updated || '');
            const dt = String(item.date || (ts ? ts.slice(0, 10) : ''));
            return {
              timestamp: ts,
              date: dt,
              line,
              status: String(item.status || 'Unknown').trim(),
              reason: String(item.reason || item.disruptionDescription || item.closureText || '').trim(),
            };
          })
          .filter((item) => item.line.length > 0 && item.date.length > 0);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function saveLocalStoredHistory(items: TubeHistoryItem[]) {
  try {
    const trimmed = items.slice(-500);
    localStorage.setItem(LOCAL_HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
}

function getInitialNavFromUrl(): {
  tab: 'live' | 'map' | 'history' | 'analytics' | 'guide';
  guideMode: GuideViewMode;
} {
  try {
    const param = new URLSearchParams(window.location.search).get('tab')?.toLowerCase();
    if (param === 'slides') return { tab: 'guide', guideMode: 'slides' };
    if (param === 'guide') return { tab: 'guide', guideMode: 'docs' };
    if (param === 'map' || param === 'history' || param === 'analytics' || param === 'live') {
      return { tab: param, guideMode: 'slides' };
    }
  } catch {
    // ignore
  }
  return { tab: 'live', guideMode: 'slides' };
}

export default function App() {
  const { user, signInWithGoogle, logout } = useAuth();
  const initialNav = useMemo(() => getInitialNavFromUrl(), []);
  // Navigation tab state: 'live' | 'map' | 'history' | 'analytics' | 'guide'
  const [activeTab, setActiveTab] = useState<'live' | 'map' | 'history' | 'analytics' | 'guide'>(
    initialNav.tab
  );
  const [guideMode, setGuideMode] = useState<GuideViewMode>(initialNav.guideMode);
  const [hubSection, setHubSection] = useState<HubSection>('insight');
  const [analyticsHubData, setAnalyticsHubData] = useState<AnalyticsHubPayload | null>(null);
  const [analyticsHubLoading, setAnalyticsHubLoading] = useState<boolean>(false);
  const [analyticsHubError, setAnalyticsHubError] = useState<string | null>(null);

  // Live line status states
  const [lines, setLines] = useState<TubeLineStatus[]>([]);
  const [loadingLines, setLoadingLines] = useState<boolean>(true);
  const [isRefreshingLines, setIsRefreshingLines] = useState<boolean>(false);
  const [lineError, setLineError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [now, setNow] = useState<Date>(new Date());
  const [secondsRemaining, setSecondsRemaining] = useState<number>(LIVE_MAP_REFRESH_SECONDS);

  // Filter & Search states for Line Cards
  const [filter, setFilter] = useState<'all' | 'disrupted' | 'good'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortByDisruptedFirst, setSortByDisruptedFirst] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<'grid' | 'compact'>('grid');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(false);

  // Map stations states
  const [stations, setStations] = useState<TubeStation[]>([]);
  const [stationsUpdatedAt, setStationsUpdatedAt] = useState<string | null>(null);
  const [stationsLoading, setStationsLoading] = useState<boolean>(true);
  const [stationsRefreshing, setStationsRefreshing] = useState<boolean>(false);
  const [stationsError, setStationsError] = useState<string | null>(null);

  // History & Sheet Analytics states
  const [historyData, setHistoryData] = useState<TubeHistoryItem[]>([]);
  const [statusSnapshots, setStatusSnapshots] = useState<StatusSheetSnapshot[]>([]);
  const [disruptionEvents, setDisruptionEvents] = useState<DisruptionEventItem[]>([]);
  const [importedSnapshots, setImportedSnapshots] = useState<StatusSheetSnapshot[]>([]);
  const [importedDisruptions, setImportedDisruptions] = useState<DisruptionEventItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyLastUpdated, setHistoryLastUpdated] = useState<Date | null>(null);
  const [isUsingSampleData, setIsUsingSampleData] = useState<boolean>(false);

  // Cross-tab synced Historical Period filter (activated automatically when user picks dates/periods in History)
  const [isPeriodFilterActive, setIsPeriodFilterActive] = useState<boolean>(false);
  const [timeframeSelection, setTimeframeSelection] = useState<TimeframeSelection>({
    mode: 'day',
    day: '',
    week: '',
    month: '',
    quarter: '',
    year: '',
    customStart: '',
    customEnd: '',
  });
  const [historyLineFilter, setHistoryLineFilter] = useState<string>('all');
  const [mapLineFilter, setMapLineFilter] = useState<string>('all');

  // AI Chat Assistant drawer state
  const [isChatOpen, setIsChatOpen] = useState<boolean>(false);

  const countdownTimerRef = useRef<number | null>(null);
  const historyTimerRef = useRef<number | null>(null);

  // Initialize theme from system preference
  useEffect(() => {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    setIsDarkMode(prefersDark);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDarkMode]);

  // Keep live relative clock updated every second
  useEffect(() => {
    const clockInterval = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(clockInterval);
  }, []);

  // Strict anti-copy, anti-selection, anti-drag, print-block, and view-source deterrence
  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el &&
          (el.tagName === 'INPUT' ||
            el.tagName === 'TEXTAREA' ||
            el.isContentEditable)
      );
    };

    const isOwnerInputAllowed = (target: EventTarget | null) =>
      isEditable(target);

    const handleContextMenu = (e: MouseEvent) => {
      if (!isOwnerInputAllowed(e.target)) {
        e.preventDefault();
      }
    };

    const handleSelectStart = (e: Event) => {
      if (!isOwnerInputAllowed(e.target)) {
        e.preventDefault();
      }
    };

    const handleSelectionChange = () => {
      const active = document.activeElement;
      if (!isOwnerInputAllowed(active)) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
          sel.removeAllRanges();
        }
      }
    };

    const handleCopyOrCut = (e: ClipboardEvent) => {
      const active = document.activeElement;
      if (!isOwnerInputAllowed(e.target) && !isOwnerInputAllowed(active)) {
        e.preventDefault();
        try {
          e.clipboardData?.clearData();
          e.clipboardData?.setData('text/plain', '');
        } catch {
          // ignore
        }
        window.getSelection()?.removeAllRanges();
      }
    };

    const handleDragStart = (e: DragEvent) => {
      if (!isOwnerInputAllowed(e.target)) {
        e.preventDefault();
      }
    };

    const handleBeforePrint = (e: Event) => {
      e.preventDefault();
    };

    const handleBlockedShortcut = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const hasModifier = e.ctrlKey || e.metaKey;

      if (e.key === 'F12') {
        e.preventDefault();
        return;
      }

      if (hasModifier && e.shiftKey && ['i', 'j', 'c', 'k'].includes(key)) {
        e.preventDefault();
        return;
      }

      if (isOwnerInputAllowed(e.target)) {
        if (hasModifier && ['u', 's', 'p'].includes(key)) {
          e.preventDefault();
        }
        return;
      }

      if (hasModifier && ['c', 'x', 'a', 'u', 's', 'p'].includes(key)) {
        e.preventDefault();
        window.getSelection()?.removeAllRanges();
      }
    };

    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('selectstart', handleSelectStart);
    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('copy', handleCopyOrCut);
    document.addEventListener('cut', handleCopyOrCut);
    document.addEventListener('dragstart', handleDragStart);
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('keydown', handleBlockedShortcut, { capture: true });

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('selectstart', handleSelectStart);
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('copy', handleCopyOrCut);
      document.removeEventListener('cut', handleCopyOrCut);
      document.removeEventListener('dragstart', handleDragStart);
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('keydown', handleBlockedShortcut, { capture: true });
    };
  }, []);

  // Fetch live line status
  const fetchLineStatus = useCallback(async (isManual: boolean = false) => {
    if (isManual) {
      setIsRefreshingLines(true);
    }

    try {
      const response = await fetch(TUBE_API_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });

      if (!response.ok) {
        throw new Error(
          `Service returned HTTP ${response.status} (${response.statusText})`
        );
      }

      const rawData = await response.json();

      if (!Array.isArray(rawData)) {
        throw new Error('Received unexpected response format from live status feed');
      }

      const currentTime = new Date();
      const nowIso = currentTime.toISOString();

      const normalizedData: TubeLineStatus[] = rawData
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          line: String(item.line || item.name || item.id || 'Unknown Line').trim(),
          status: String(item.status || 'Unknown').trim(),
          reason: String(item.reason || item.disruptionDescription || item.closureText || '').trim(),
          updated: String(item.updated || item.fetchedAt || item.timestamp || nowIso),
        }));

      setLines(normalizedData);
      setLineError(null);
      setLastUpdated(currentTime);

      // Record snapshot into local history
      const todayStr = nowIso.slice(0, 10);
      const newSnapshots: TubeHistoryItem[] = normalizedData.map((item) => ({
        timestamp: item.updated || nowIso,
        date: todayStr,
        line: item.line,
        status: item.status,
        reason: item.reason || '',
      }));

      const existingHistory = getLocalStoredHistory();
      saveLocalStoredHistory([...existingHistory, ...newSnapshots]);

      return normalizedData;
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to connect to live London Underground feed';

      // Keep showing last good data!
      setLineError(message);
      return null;
    } finally {
      setLoadingLines(false);
      setIsRefreshingLines(false);
    }
  }, []);

  // Fetch stations for the map
  const fetchMapStations = useCallback(async (isManual: boolean = false, fallbackLines?: TubeLineStatus[]) => {
    if (isManual) {
      setStationsRefreshing(true);
    }

    try {
      const response = await fetch(TUBE_MAP_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });

      const text = await response.text();
      let parsed: TubeMapResponse | null = null;

      try {
        parsed = JSON.parse(text);
      } catch {
        console.warn('Map endpoint returned non-JSON payload');
      }

      if (parsed && Array.isArray(parsed.stations) && parsed.stations.length > 0) {
        setStations(parsed.stations);
        setStationsUpdatedAt(parsed.updated || new Date().toISOString());
        setStationsError(null);
      } else {
        // Fallback: If remote map endpoint has an issue (e.g. Cache size limit),
        // derive fresh station statuses from live line telemetry (or keep last good stations if no live lines)
        const currentLines = fallbackLines && fallbackLines.length > 0 ? fallbackLines : lines;
        if (currentLines.length > 0) {
          setStations(deriveStationsFromLines(currentLines));
          setStationsUpdatedAt(new Date().toISOString());
        } else {
          setStations((prev) => (prev.length > 0 ? prev : deriveStationsFromLines([])));
          setStationsUpdatedAt((prev) => prev || new Date().toISOString());
        }
        setStationsError(
          'Remote station map feed is temporarily unavailable. Displaying station statuses derived from live TfL telemetry.'
        );
      }
    } catch (err: unknown) {
      console.warn('Error fetching map stations:', err);
      const currentLines = fallbackLines && fallbackLines.length > 0 ? fallbackLines : lines;
      if (currentLines.length > 0) {
        setStations(deriveStationsFromLines(currentLines));
        setStationsUpdatedAt(new Date().toISOString());
      } else {
        setStations((prev) => (prev.length > 0 ? prev : deriveStationsFromLines([])));
        setStationsUpdatedAt((prev) => prev || new Date().toISOString());
      }
      setStationsError(
        'Could not reach remote map server. Displaying station telemetry derived from live TfL feed.'
      );
    } finally {
      setStationsLoading(false);
      setStationsRefreshing(false);
    }
  }, [lines]);

  // Combined refresh for live line and station map data (every 60s)
  const refreshLiveAndMap = useCallback(async (isManual: boolean = false) => {
    setSecondsRemaining(LIVE_MAP_REFRESH_SECONDS);
    const freshLines = await fetchLineStatus(isManual);
    await fetchMapStations(isManual, freshLines || undefined);
  }, [fetchLineStatus, fetchMapStations]);

  // Fetch history, Status sheet, and Disruptions sheet data (synced every 60s with live sheet)
  const fetchHistory = useCallback(async (isManual: boolean = false) => {
    if (isManual) {
      setHistoryLoading(true);
    }

    try {
      const [histRes, statusRes, disruptionsRes] = await Promise.allSettled([
        fetch(TUBE_HISTORY_URL, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        }),
        fetch(TUBE_STATUS_SHEET_URL, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        }),
        fetch(TUBE_DISRUPTIONS_SHEET_URL, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        }),
      ]);

      let loadedAnySheet = false;

      if (statusRes.status === 'fulfilled' && statusRes.value.ok) {
        try {
          const statusJson = await statusRes.value.json();
          if (Array.isArray(statusJson) && statusJson.length > 0) {
            const normalizedStatus = normalizeStatusSheetRows(statusJson);
            if (normalizedStatus.length > 0) {
              setStatusSnapshots((prev) => {
                const map = new Map<string, StatusSheetSnapshot>();
                prev.forEach((s) => map.set(`${s.snapshotId}_${s.timestampMs}`, s));
                normalizedStatus.forEach((s) => map.set(`${s.snapshotId}_${s.timestampMs}`, s));
                return Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
              });
              loadedAnySheet = true;
            }
          }
        } catch {
          console.warn('Status sheet endpoint returned non-JSON payload');
        }
      }

      if (disruptionsRes.status === 'fulfilled' && disruptionsRes.value.ok) {
        try {
          const disruptionsJson = await disruptionsRes.value.json();
          if (Array.isArray(disruptionsJson) && disruptionsJson.length > 0) {
            const normalizedDisruptions = normalizeDisruptionRows(disruptionsJson);
            if (normalizedDisruptions.length > 0) {
              setDisruptionEvents((prev) => {
                const map = new Map<string, DisruptionEventItem>();
                prev.forEach((d) => map.set(`${d.snapshotId}-${d.line}-${d.event}-${d.timestampMs}`, d));
                normalizedDisruptions.forEach((d) =>
                  map.set(`${d.snapshotId}-${d.line}-${d.event}-${d.timestampMs}`, d)
                );
                return Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
              });
              loadedAnySheet = true;
            }
          }
        } catch {
          console.warn('Disruptions sheet endpoint returned non-JSON payload');
        }
      }

      if (histRes.status === 'fulfilled' && histRes.value.ok) {
        try {
          const parsedData = await histRes.value.json();
          if (Array.isArray(parsedData) && parsedData.length > 0) {
            const nowIso = new Date().toISOString();
            const normalizedHistory: TubeHistoryItem[] = parsedData
              .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
              .map((item) => {
                const ts = String(item.timestamp || item.fetchedAt || item.updated || nowIso);
                const dt = String(item.date || ts.slice(0, 10));
                return {
                  timestamp: ts,
                  date: dt,
                  line: String(item.line || item.name || item.id || 'Unknown Line').trim(),
                  status: String(item.status || 'Unknown').trim(),
                  reason: String(item.reason || item.disruptionDescription || item.closureText || '').trim(),
                };
              });

            const local = getLocalStoredHistory();
            const hasMultiDayRemote = new Set(normalizedHistory.map((h) => h.date)).size > 1;
            setHistoryData(hasMultiDayRemote || local.length === 0 ? normalizedHistory : [...local, ...normalizedHistory]);
            loadedAnySheet = true;
          }
        } catch {
          console.warn('History endpoint returned non-JSON payload');
        }
      }

      if (loadedAnySheet) {
        setHistoryError(null);
        setHistoryLastUpdated(new Date());
        setIsUsingSampleData(false);
      } else {
        const local = getLocalStoredHistory();
        if (local.length > 0) {
          setHistoryData((prev) => (prev.length > 0 ? prev : local));
        }
        setHistoryError('Remote history archive is initializing or temporarily unavailable');
      }
    } catch (err: unknown) {
      console.warn('Error fetching remote history:', err);
      const local = getLocalStoredHistory();
      if (local.length > 0) {
        setHistoryData((prev) => (prev.length > 0 ? prev : local));
      }
      setHistoryError('Could not reach remote history server');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const fetchAnalyticsHub = useCallback(async () => {
    setAnalyticsHubLoading(true);
    try {
      const res = await fetch('/api/analytics/hub', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as AnalyticsHubPayload;
      setAnalyticsHubData(json);
      setAnalyticsHubError(null);
    } catch (err: unknown) {
      setAnalyticsHubError(
        err instanceof Error ? err.message : 'Unable to load analytics hub telemetry'
      );
    } finally {
      setAnalyticsHubLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    refreshLiveAndMap(false);
    fetchHistory(false);
    fetchAnalyticsHub();
  }, [refreshLiveAndMap, fetchHistory, fetchAnalyticsHub]);

  // 60-second automatic refresh timer for live, map, and live sheet data (without reloading the page)
  useEffect(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
    }

    countdownTimerRef.current = window.setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          refreshLiveAndMap(false);
          fetchHistory(false);
          fetchAnalyticsHub();
          return LIVE_MAP_REFRESH_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
      }
    };
  }, [refreshLiveAndMap, fetchHistory, fetchAnalyticsHub]);

  // Keep secondary reference cleaned up
  useEffect(() => {
    if (historyTimerRef.current) {
      clearInterval(historyTimerRef.current);
      historyTimerRef.current = null;
    }
  }, []);

  // Keyboard shortcut: Press 'r' to refresh current view
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.key === 'r' || e.key === 'R') &&
        !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)
      ) {
        if (activeTab === 'history') {
          fetchHistory(true);
        } else if (activeTab === 'analytics') {
          fetchAnalyticsHub();
        } else {
          refreshLiveAndMap(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, refreshLiveAndMap, fetchHistory, fetchAnalyticsHub]);

  // Unified History snapshots for History Explorer + Cross-tab Period Sync
  const effectiveSnapshots = useMemo<StatusSheetSnapshot[]>(() => {
    if (statusSnapshots.length > 0 && !isUsingSampleData) {
      return statusSnapshots;
    }
    if (historyData.length > 0) {
      const derived = convertHistoryItemsToStatusSnapshots(historyData);
      if (statusSnapshots.length > 0) {
        const map = new Map<string, StatusSheetSnapshot>();
        derived.forEach((s) => map.set(s.snapshotId, s));
        statusSnapshots.forEach((s) => map.set(s.snapshotId, s));
        return Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
      }
      return derived;
    }
    return statusSnapshots;
  }, [statusSnapshots, historyData, isUsingSampleData]);

  const availablePeriods = useMemo(
    () => extractAvailablePeriods(effectiveSnapshots, disruptionEvents),
    [effectiveSnapshots, disruptionEvents]
  );

  // Populate initial default timeframe bounds silently (keeps app LIVE on first load)
  useEffect(() => {
    setTimeframeSelection((prev) => {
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
  }, [availablePeriods]);

  const handleHistoryTimeframeChange = useCallback(
    (next: TimeframeSelection, activateSync: boolean = true) => {
      setTimeframeSelection(next);
      if (activateSync) {
        setIsPeriodFilterActive(true);
      }
    },
    []
  );

  const handleHistoryLineChange = useCallback(
    (line: string, activateSync: boolean = true) => {
      setHistoryLineFilter(line);
      if (activateSync) {
        setIsPeriodFilterActive(true);
      }
    },
    []
  );

  // Derive lines + stations for the currently selected History period
  const periodTelemetry = useMemo(
    () =>
      buildPeriodLineStatuses(
        effectiveSnapshots,
        disruptionEvents,
        timeframeSelection,
        STANDARD_TUBE_LINES
      ),
    [effectiveSnapshots, disruptionEvents, timeframeSelection]
  );

  const periodStations = useMemo(
    () => deriveStationsFromLines(periodTelemetry.lines),
    [periodTelemetry.lines]
  );

  const activeNetworkLines = isPeriodFilterActive ? periodTelemetry.lines : lines;
  const activeNetworkStations = isPeriodFilterActive ? periodStations : stations;
  const activeMapUpdatedAt = isPeriodFilterActive
    ? periodTelemetry.latestSnapshotUtc
    : stationsUpdatedAt;

  // Filtered & sorted lines for Status cards (Live or Historical Synced Period)
  const displayLines = useMemo(() => {
    return activeNetworkLines
      .filter((item) => {
        const lineName = item.line || '';
        const statusText = item.status || '';
        if (
          isPeriodFilterActive &&
          historyLineFilter !== 'all' &&
          normalizeLineName(lineName).toLowerCase() !== normalizeLineName(historyLineFilter).toLowerCase()
        ) {
          return false;
        }
        if (
          searchQuery.trim() &&
          !lineName.toLowerCase().includes(searchQuery.toLowerCase().trim()) &&
          !statusText.toLowerCase().includes(searchQuery.toLowerCase().trim())
        ) {
          return false;
        }

        const severity = getStatusSeverity(statusText);
        if (filter === 'disrupted') {
          return severity !== 'good';
        }
        if (filter === 'good') {
          return severity === 'good';
        }
        return true;
      })
      .sort((a, b) => {
        if (sortByDisruptedFirst) {
          const sevA = getStatusSeverity(a.status);
          const sevB = getStatusSeverity(b.status);
          const weight = { severe: 3, minor: 2, good: 1, grey: 0 };
          if (weight[sevA] !== weight[sevB]) {
            return weight[sevB] - weight[sevA];
          }
        }
        return (a.line || '').localeCompare(b.line || '');
      });
  }, [
    activeNetworkLines,
    isPeriodFilterActive,
    historyLineFilter,
    filter,
    searchQuery,
    sortByDisruptedFirst,
  ]);

  const handleShare = () => {
    if (navigator.share) {
      navigator
        .share({
          title: 'Transport for London',
          text: 'Live London Underground line status, station map, and 7-day history',
          url: window.location.href,
        })
        .catch(() => {});
    }
  };

  const handleLoadSampleHistory = () => {
    const sample = generateRealisticSampleHistory();
    setHistoryData(sample);
    setIsUsingSampleData(true);
  };

  const handleImportSheetData = (
    newImportedSnapshots: StatusSheetSnapshot[],
    newImportedDisruptions: DisruptionEventItem[]
  ) => {
    if (newImportedSnapshots.length > 0) {
      setImportedSnapshots((prev) => {
        const map = new Map<string, StatusSheetSnapshot>();
        prev.forEach((s) => map.set(`${s.snapshotId}_${s.timestampMs}`, s));
        newImportedSnapshots.forEach((s) => map.set(`${s.snapshotId}_${s.timestampMs}`, s));
        return Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
      });
      setStatusSnapshots((prev) => {
        const map = new Map<string, StatusSheetSnapshot>();
        prev.forEach((s) => map.set(`${s.snapshotId}_${s.timestampMs}`, s));
        newImportedSnapshots.forEach((s) => map.set(`${s.snapshotId}_${s.timestampMs}`, s));
        return Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
      });
    }
    if (newImportedDisruptions.length > 0) {
      setImportedDisruptions((prev) => {
        const map = new Map<string, DisruptionEventItem>();
        prev.forEach((d) => map.set(`${d.snapshotId}-${d.line}-${d.event}-${d.timestampMs}`, d));
        newImportedDisruptions.forEach((d) =>
          map.set(`${d.snapshotId}-${d.line}-${d.event}-${d.timestampMs}`, d)
        );
        return Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
      });
      setDisruptionEvents((prev) => {
        const map = new Map<string, DisruptionEventItem>();
        prev.forEach((d) => map.set(`${d.snapshotId}-${d.line}-${d.event}-${d.timestampMs}`, d));
        newImportedDisruptions.forEach((d) =>
          map.set(`${d.snapshotId}-${d.line}-${d.event}-${d.timestampMs}`, d)
        );
        return Array.from(map.values()).sort((a, b) => a.timestampMs - b.timestampMs);
      });
    }
    setIsUsingSampleData(false);
    setHistoryError(null);
  };

  // Determine if any fetching is in progress for the small loading indicator
  const isFetchingAny = isRefreshingLines || stationsRefreshing || historyLoading;

  // Header "Last updated" time string for all tabs
  const headerLastUpdatedStr = lastUpdated
    ? lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'Connecting...';

  const delayedLineCount = useMemo(
    () =>
      lines.filter((line) => {
        const sev = getStatusSeverity(line.status);
        return sev === 'minor' || sev === 'severe';
      }).length,
    [lines]
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors font-sans antialiased selection:bg-[#0019A8] selection:text-white">
      {/* Top Banner Navigation Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          {/* Brand & Small Loading Indicator */}
          <div className="flex items-center gap-3">
            <TubeRoundel size={38} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">
                  Transport for London
                </h1>
                {/* Small loading indicator while fetching */}
                {isFetchingAny ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20">
                    <RefreshCw className="w-3 h-3 text-blue-600 animate-spin" />
                    Updating...
                  </span>
                ) : isPeriodFilterActive ? (
                  <button
                    type="button"
                    onClick={() => setIsPeriodFilterActive(false)}
                    title="Viewing Historical Period — click to return to Live"
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition-colors cursor-pointer"
                  >
                    <Calendar className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                    <span>SYNCED PERIOD</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                    <Radio className="w-3 h-3 text-emerald-500 animate-pulse" />
                    LIVE
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Official real-time network telemetry, interactive station map & archive
              </p>
            </div>
          </div>

          {/* Five Tabs at the top: Live Status, Map, History, Data & ML, Project Guide */}
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap max-w-full">
            <nav
              role="tablist"
              className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-700/80 text-xs font-semibold overflow-x-auto max-w-full"
            >
              {/* Tab 1: Live Status */}
              <button
                role="tab"
                aria-selected={activeTab === 'live'}
                onClick={() => setActiveTab('live')}
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'live'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{isPeriodFilterActive ? 'Period Status' : 'Live Status'}</span>
              </button>

              {/* Tab 2: Map */}
              <button
                role="tab"
                aria-selected={activeTab === 'map'}
                onClick={() => setActiveTab('map')}
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'map'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400" />
                <span>Map</span>
              </button>

              {/* Tab 3: History */}
              <button
                role="tab"
                aria-selected={activeTab === 'history'}
                onClick={() => setActiveTab('history')}
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'history'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <HistoryIcon className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                <span>History</span>
              </button>

              {/* Tab 4: Data & ML Engineering Hub */}
              <button
                role="tab"
                aria-selected={activeTab === 'analytics'}
                onClick={() => setActiveTab('analytics')}
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'analytics'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400" />
                <span>Data &amp; ML</span>
              </button>

              {/* Tab 5: Project Guide (Whole Project & Per-Page Deep Dive) */}
              <button
                role="tab"
                aria-selected={activeTab === 'guide'}
                onClick={() => setActiveTab('guide')}
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'guide'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Project Guide</span>
              </button>
            </nav>

            {/* Area 2: Compact Data Freshness & Pipeline Status Badge */}
            {analyticsHubData?.dataQuality && (
              <button
                type="button"
                onClick={() => {
                  setHubSection('quality');
                  setActiveTab('analytics');
                }}
                title="View Data Quality, Poll Failures & Missing-Minute Gap Report"
                className={`hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold tabular-nums cursor-pointer shrink-0 transition-colors ${
                  analyticsHubData.dataQuality.status === 'healthy'
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
                    : analyticsHubData.dataQuality.status === 'warning'
                    ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300'
                    : 'bg-red-50/80 dark:bg-red-950/30 border-red-200 dark:border-red-800/60 text-red-800 dark:text-red-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    analyticsHubData.dataQuality.status === 'healthy'
                      ? 'bg-emerald-500'
                      : analyticsHubData.dataQuality.status === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-red-500'
                  }`}
                />
                <span>
                  Data {analyticsHubData.dataQuality.overallCompletenessPct}% ·{' '}
                  {analyticsHubData.dataQuality.newestRecordAgeSeconds !== null
                    ? analyticsHubData.dataQuality.newestRecordAgeSeconds < 60
                      ? `${analyticsHubData.dataQuality.newestRecordAgeSeconds}s`
                      : `${Math.floor(analyticsHubData.dataQuality.newestRecordAgeSeconds / 60)}m`
                    : '—'}
                </span>
              </button>
            )}

            {/* "Last updated" time shows in the header on EVERY tab as required */}
            <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 rounded-lg border border-slate-200/60 dark:border-slate-700/60 shrink-0">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Last updated:{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {headerLastUpdatedStr}
                </strong>
                {lastUpdated && (
                  <span className="hidden lg:inline opacity-70">
                    {' '}({formatRelativeTime(lastUpdated, now)})
                  </span>
                )}
              </span>
            </div>

            {/* Refresh Now button on header */}
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'history') {
                  fetchHistory(true);
                } else if (activeTab === 'analytics') {
                  fetchAnalyticsHub();
                } else {
                  refreshLiveAndMap(true);
                }
              }}
              disabled={isFetchingAny || analyticsHubLoading}
              aria-label="Refresh now"
              className="px-3 py-1.5 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white font-medium text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-60 cursor-pointer active:scale-95 shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isFetchingAny || analyticsHubLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh now</span>
            </button>

            {/* SignalBox rail assistant trigger */}
            <button
              type="button"
              onClick={() => setIsChatOpen(true)}
              aria-label="Open SignalBox rail assistant"
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0"
            >
              <LondonTrainLogo size={18} />
              <span>Ask SignalBox</span>
            </button>

            {/* Google Sign-In for Analyst Write Actions */}
            {user ? (
              <button
                type="button"
                onClick={() => void logout()}
                title={`Signed in as ${user.email || 'Analyst'} — click to sign out`}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline max-w-[110px] truncate">
                  {user.displayName || user.email?.split('@')[0] || 'Analyst'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                title="Sign in with Google to run warehouse syncs, classify causes, verify labels, or run evals"
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <LogIn className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400" />
                <span className="hidden sm:inline">Sign in</span>
              </button>
            )}

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="p-1.5 rounded-lg border border-slate-200/60 dark:border-slate-700/60 bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDarkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-600" />
              )}
            </button>

            {/* Share */}
            <button
              type="button"
              onClick={handleShare}
              className="hidden sm:inline-flex p-1.5 rounded-lg border border-slate-200/60 dark:border-slate-700/60 bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              title="Share dashboard"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-6">
        {/* Global Synced Period Banner when user selected dates/period in History */}
        {isPeriodFilterActive && activeTab !== 'history' && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-start sm:items-center gap-2.5 text-xs text-amber-950 dark:text-amber-100">
              <Calendar className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Synced to History Period: <span className="font-bold">{periodTelemetry.periodLabel}</span>
                  {historyLineFilter !== 'all' && (
                    <span className="ml-1.5 px-2 py-0.5 rounded bg-amber-200/70 dark:bg-amber-900/60 text-[11px]">
                      {historyLineFilter} Line Only
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 tabular-nums">
                  {periodTelemetry.hasData
                    ? `${periodTelemetry.snapshotCount.toLocaleString()} snapshots · ${periodTelemetry.disruptionStartedCount} disruptions started`
                    : 'No snapshots recorded for this period yet — lines and stations show Unknown'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {historyLineFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setHistoryLineFilter('all')}
                  className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white/80 dark:bg-slate-900/70 text-amber-900 dark:text-amber-200 text-xs font-semibold hover:bg-white dark:hover:bg-slate-900 transition-colors cursor-pointer"
                >
                  Show All Lines
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white/80 dark:bg-slate-900/70 text-amber-900 dark:text-amber-200 text-xs font-semibold hover:bg-white dark:hover:bg-slate-900 transition-colors cursor-pointer"
              >
                Change Dates
              </button>
              <button
                type="button"
                onClick={() => setIsPeriodFilterActive(false)}
                className="px-3 py-1.5 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                Return to Live
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: Live Status Tab (or Synced Historical Period Status) */}
        {activeTab === 'live' && (
          <div className="space-y-5">
            {/* Friendly message if fetch fails on Live Status tab while keeping last good data */}
            {!isPeriodFilterActive && lineError && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between flex-wrap gap-2 shadow-xs">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    <strong>Live Feed Notice:</strong> Could not connect to remote status feed ({lineError}). Keeping last good data on display from{' '}
                    {lastUpdated?.toLocaleTimeString() || 'recent update'}.
                  </span>
                </div>
                <button
                  onClick={() => refreshLiveAndMap(true)}
                  className="font-semibold underline hover:opacity-80 cursor-pointer"
                >
                  Retry now
                </button>
              </div>
            )}

            {!isPeriodFilterActive && loadingLines && lines.length === 0 ? (
              <LoadingSkeleton />
            ) : !isPeriodFilterActive && lines.length === 0 && lineError ? (
              <ErrorMessage
                error={lineError}
                onRetry={() => refreshLiveAndMap(true)}
                isRetrying={isRefreshingLines}
              />
            ) : (
              <>
                {/* Header & Controls */}
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {isPeriodFilterActive
                        ? `Underground Lines Status — ${periodTelemetry.periodLabel}`
                        : 'Underground Lines Status'}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isPeriodFilterActive
                        ? `Historical reliability, disruption reasons & snapshot counts synced from History (${historyLineFilter === 'all' ? 'All Lines' : `${historyLineFilter} Line`})`
                        : 'Real-time status badges, disruption reasons, and ticket acceptance across all lines'}
                    </p>
                  </div>

                  {/* View Mode Toggle: Grid vs Compact */}
                  <div className="flex items-center bg-slate-100 dark:bg-slate-800/80 rounded-lg p-0.5 border border-slate-200/60 dark:border-slate-700/60">
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      className={`p-1.5 rounded-md transition-colors ${
                        viewMode === 'grid'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                      title="Grid Card View"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('compact')}
                      className={`p-1.5 rounded-md transition-colors ${
                        viewMode === 'compact'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                      title="Compact Board View"
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* KPI Network Summary */}
                <NetworkStats
                  lines={activeNetworkLines}
                  filter={filter}
                  onFilterChange={setFilter}
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  sortByDisruptedFirst={sortByDisruptedFirst}
                  onToggleSort={() => setSortByDisruptedFirst(!sortByDisruptedFirst)}
                />

                {/* Lines Cards Grid or Compact View */}
                {displayLines.length === 0 ? (
                  <div className="p-12 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <TubeRoundel size={40} className="mx-auto mb-3 opacity-60" />
                    <h4 className="text-base font-bold text-slate-800 dark:text-slate-200">
                      No matching Underground lines found
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                      {searchQuery
                        ? `No lines match the search term "${searchQuery}". Try clearing your search.`
                        : 'No lines match the selected filter criteria.'}
                    </p>
                  </div>
                ) : viewMode === 'grid' ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {displayLines.map((item) => (
                      <LineCard
                        key={item.line}
                        item={item}
                        now={now}
                        isHistoricalPeriod={isPeriodFilterActive}
                        periodLabel={periodTelemetry.periodLabel}
                        periodMetric={
                          isPeriodFilterActive
                            ? periodTelemetry.lineMetrics[item.line]
                            : undefined
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
                    {displayLines.map((item) => (
                      <LineCard
                        key={item.line}
                        item={item}
                        now={now}
                        isHistoricalPeriod={isPeriodFilterActive}
                        periodLabel={periodTelemetry.periodLabel}
                        periodMetric={
                          isPeriodFilterActive
                            ? periodTelemetry.lineMetrics[item.line]
                            : undefined
                        }
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 2: Map Tab */}
        {activeTab === 'map' && (
          <div className="space-y-4">
            <StationsMap
              stations={activeNetworkStations}
              lines={activeNetworkLines}
              updatedAt={activeMapUpdatedAt}
              isLoading={!isPeriodFilterActive && stationsLoading}
              isBackgroundRefreshing={!isPeriodFilterActive && stationsRefreshing}
              errorMessage={isPeriodFilterActive ? null : stationsError}
              onRefreshNow={() => (isPeriodFilterActive ? fetchHistory(true) : refreshLiveAndMap(true))}
              secondsRemaining={secondsRemaining}
              selectedLineFilter={isPeriodFilterActive ? historyLineFilter : mapLineFilter}
              onSelectLineFilter={(line) => {
                if (isPeriodFilterActive) {
                  setHistoryLineFilter(line);
                } else {
                  setMapLineFilter(line);
                }
              }}
              activePeriodLabel={isPeriodFilterActive ? periodTelemetry.periodLabel : null}
              isHistoricalPeriod={isPeriodFilterActive}
              onReturnToLive={() => setIsPeriodFilterActive(false)}
            />

            {/* Quick status summary below map */}
            {activeNetworkLines.length > 0 && (
              <NetworkStats
                lines={activeNetworkLines}
                filter={filter}
                onFilterChange={setFilter}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                sortByDisruptedFirst={sortByDisruptedFirst}
                onToggleSort={() => setSortByDisruptedFirst(!sortByDisruptedFirst)}
              />
            )}
          </div>
        )}

        {/* TAB 3: History & Performance Analytics Tab */}
        {activeTab === 'history' && (
          <HistoryView
            historyData={historyData}
            statusSnapshots={statusSnapshots}
            disruptionEvents={disruptionEvents}
            isLoading={historyLoading}
            errorMessage={historyError}
            onRefresh={() => fetchHistory(true)}
            onLoadSampleData={handleLoadSampleHistory}
            onImportSheetData={handleImportSheetData}
            isUsingSampleData={isUsingSampleData}
            secondsRemaining={secondsRemaining}
            lastSyncedAt={historyLastUpdated}
            timeframeSelection={timeframeSelection}
            onTimeframeSelectionChange={handleHistoryTimeframeChange}
            selectedLine={historyLineFilter}
            onSelectedLineChange={handleHistoryLineChange}
            isPeriodFilterActive={isPeriodFilterActive}
            onReturnToLive={() => setIsPeriodFilterActive(false)}
          />
        )}

        {/* TAB 4: Data Engineering, Freshness, Causes, Forecast & SignalBox Evals */}
        {activeTab === 'analytics' && (
          <AnalyticsHubView
            data={analyticsHubData}
            loading={analyticsHubLoading}
            error={analyticsHubError}
            activeSection={hubSection}
            onSectionChange={setHubSection}
            onRefresh={() => void fetchAnalyticsHub()}
          />
        )}

        {/* TAB 5: Whole Project & Per-Page Architecture Guide */}
        {activeTab === 'guide' && (
          <TflProjectGuide
            liveLineCount={lines.length}
            delayedLineCount={delayedLineCount}
            stationCount={stations.length}
            snapshotCount={Math.max(
              statusSnapshots.length,
              analyticsHubData?.warehouse?.totals?.distinctSnapshots || 0
            )}
            disruptionCount={Math.max(
              disruptionEvents.length,
              analyticsHubData?.warehouse?.totals?.totalDisruptionEvents || 0
            )}
            lastUpdated={lastUpdated}
            initialMode={guideMode}
            onModeChange={(nextMode) => {
              setGuideMode(nextMode);
              try {
                const url = new URL(window.location.href);
                url.searchParams.set('tab', nextMode === 'slides' ? 'slides' : 'guide');
                window.history.replaceState({}, '', url.toString());
              } catch {
                // ignore
              }
            }}
            onNavigateTab={(tab, section) => {
              if (section) setHubSection(section);
              setActiveTab(tab);
            }}
            onOpenChat={() => setIsChatOpen(true)}
          />
        )}
      </main>

      {/* Footer Info */}
      <footer className="mt-12 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>
              <strong>Transport for London</strong> — Live line status, interactive station map, and Status & Disruptions telemetry.
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span>Protected by Application Firewall · Built by Bhanu Prakash Pakanati · {HISTORY_REFRESH_SECONDS}s refresh</span>
          </div>
        </div>
      </footer>

      {/* Bottom-left SignalBox quick trigger (avoids overlapping bottom-right map legend) */}
      {!isChatOpen && (
        <button
          type="button"
          onClick={() => setIsChatOpen(true)}
          aria-label="Open SignalBox rail assistant"
          className="fixed bottom-5 left-5 z-40 pl-2.5 pr-4 py-2 rounded-xl bg-[#0019A8] hover:bg-[#001489] text-white font-semibold text-xs sm:text-sm inline-flex items-center gap-2 shadow-lg transition-all cursor-pointer active:scale-95 border border-white/15"
        >
          <LondonTrainLogo size={24} />
          <span>SignalBox</span>
        </button>
      )}

      {/* Grounded SignalBox Drawer */}
      <TubeChatAgent
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        lines={lines}
        stations={stations}
        historyData={historyData}
        statusSnapshots={statusSnapshots}
        disruptionEvents={disruptionEvents}
        importedSnapshots={importedSnapshots}
        importedDisruptions={importedDisruptions}
        activeTab={activeTab}
        lastUpdated={lastUpdated}
      />
    </div>
  );
}
