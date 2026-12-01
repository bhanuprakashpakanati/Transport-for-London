import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  CloudUpload,
  Cpu,
  Database,
  ExternalLink,
  History as HistoryIcon,
  Layers,
  MapPin,
  Pencil,
  Presentation,
  RotateCcw,
  Share2,
  ShieldCheck,
  Terminal,
  Workflow,
  X,
} from 'lucide-react';
import type { HubSection } from './TflAnalyticsHub';
import { useAuth } from '../context/AuthContext';
import { isVerifiedOwnerUser } from '../lib/firebase';
import {
  formatReadableFirestoreError,
  resetSlideOverride,
  saveShowcaseBanner,
  saveSlideOverride,
  SLIDE_SCHEMA_LIMITS,
  subscribeToShowcaseMeta,
  subscribeToSlideOverrides,
  type CanonicalSlideId,
  type ShowcaseMeta,
  type SlideBullet,
  type SlideOverride,
} from '../services/tflLiveSlides';

export type GuidePageId =
  | 'overview'
  | 'live'
  | 'map'
  | 'history'
  | 'analytics'
  | 'signalbox';

export type GuideViewMode = 'docs' | 'slides';

interface TflProjectGuideProps {
  liveLineCount: number;
  delayedLineCount?: number;
  stationCount: number;
  snapshotCount: number;
  disruptionCount: number;
  lastUpdated?: Date | null;
  initialMode?: GuideViewMode;
  onModeChange?: (mode: GuideViewMode) => void;
  onNavigateTab: (tab: 'live' | 'map' | 'history' | 'analytics', hubSection?: HubSection) => void;
  onOpenChat: () => void;
}

interface GuideNavItem {
  id: GuidePageId;
  label: string;
  subtitle: string;
  targetTab?: 'live' | 'map' | 'history' | 'analytics';
  isChat?: boolean;
  icon: React.ReactNode;
}

const GUIDE_PAGES: GuideNavItem[] = [
  {
    id: 'overview',
    label: 'Whole Project Overview',
    subtitle: 'System architecture, data flow & stack',
    icon: <BookOpen className="w-4 h-4 text-[#0019A8] dark:text-blue-400" />,
  },
  {
    id: 'live',
    label: 'Live Status Tab',
    subtitle: 'Real-time board, KPIs & period sync',
    targetTab: 'live',
    icon: <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
  },
  {
    id: 'map',
    label: '3D City Map & Street View',
    subtitle: 'MapLibre 3D city & Leaflet street map',
    targetTab: 'map',
    icon: <MapPin className="w-4 h-4 text-[#0019A8] dark:text-blue-400" />,
  },
  {
    id: 'history',
    label: 'History Tab',
    subtitle: 'Timeframes, timelines & transition log',
    targetTab: 'history',
    icon: <HistoryIcon className="w-4 h-4 text-purple-600 dark:text-purple-400" />,
  },
  {
    id: 'analytics',
    label: 'Data & ML + SQL Workbench',
    subtitle: 'Warehouse, ML, Evals & PostgreSQL IDE',
    targetTab: 'analytics',
    icon: <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />,
  },
  {
    id: 'signalbox',
    label: 'SignalBox AI Assistant',
    subtitle: 'Tool-grounded Gemini rail analyst',
    isChat: true,
    icon: <Bot className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
  },
];

function SectionHeading({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="border-b border-slate-200 dark:border-slate-800 pb-3 mb-4">
      <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
        {title}
      </h3>
      {subtitle && (
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          {subtitle}
        </p>
      )}
    </div>
  );
}

function SpecTable({
  rows,
}: {
  rows: Array<{ label: string; value: string; detail: string }>;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
      <table className="w-full text-xs text-left border-collapse">
        <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700">
          <tr>
            <th className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-200 w-44">
              Component / Route
            </th>
            <th className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-200 w-56">
              Implementation
            </th>
            <th className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-200">
              Responsibility
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => (
            <tr key={r.label} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
              <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100 align-top">
                {r.label}
              </td>
              <td className="py-2.5 px-3 font-mono text-[#0019A8] dark:text-blue-400 align-top">
                {r.value}
              </td>
              <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 leading-relaxed align-top">
                {r.detail}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface ProjectSlide {
  id: CanonicalSlideId;
  eyebrow: string;
  title: string;
  summary: string;
  accentColor: string;
  bullets: SlideBullet[];
  specs: Array<{ label: string; value: string }>;
  targetTab?: 'live' | 'map' | 'history' | 'analytics';
  targetHubSection?: HubSection;
  isChat?: boolean;
  ctaLabel: string;
  isLiveSynced?: boolean;
  syncedAtIso?: string | null;
}

function formatLondonClock(date: Date | null | undefined): string {
  if (!date) return 'Syncing live...';
  try {
    return `${date.toLocaleTimeString('en-GB', {
      timeZone: 'Europe/London',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })} London`;
  } catch {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
}

function buildBaselineSlides(metrics: {
  liveLineCount: number;
  delayedLineCount: number;
  stationCount: number;
  snapshotCount: number;
  disruptionCount: number;
  londonTime: string;
}): ProjectSlide[] {
  const lineTotal = metrics.liveLineCount > 0 ? metrics.liveLineCount : 14;
  const stationTotal = metrics.stationCount > 0 ? metrics.stationCount : 87;
  const delayedCount = Math.max(0, metrics.delayedLineCount);
  const delayedLabel =
    delayedCount === 0
      ? 'All Good Service'
      : `${delayedCount} ${delayedCount === 1 ? 'Line' : 'Lines'} Delayed`;
  const snapshotLabel = metrics.snapshotCount.toLocaleString();
  const disruptionLabel = metrics.disruptionCount.toLocaleString();

  return [
    {
      id: 'what',
      eyebrow: 'Slide 01 · What Was Built',
      title: 'Transport for London — Real-Time & Historical Telemetry Platform',
      summary:
        'An end-to-end London Underground & Rail telemetry product built in Google AI Studio pairing 60-second live network monitoring with a MapLibre GL 3D London City Transit Map, Cloud SQL warehousing, ML forecasting, SQL Workbench, and SignalBox AI.',
      accentColor: '#0019A8',
      bullets: [
        {
          heading: 'Operational Live Board',
          text: `Tracks ${lineTotal} Tube & Rail lines on a 60s refresh cycle with disrupted-first sorting (${delayedLabel}) and ticket acceptance alerts.`,
        },
        {
          heading: '3D City Transit Map',
          text: 'MapLibre GL 3D extruded Central London blocks, River Thames geometry, 14 official TfL line corridors, and animated blue rail flows.',
        },
        {
          heading: 'Warehouse, ML & Hardened API',
          text: 'Cloud SQL PostgreSQL rollups, Gemini cause classification, GBDT forecasting, SQL Workbench, and application firewall protection.',
        },
      ],
      specs: [
        { label: 'Live Network', value: `${lineTotal} Lines · ${delayedLabel}` },
        { label: 'Tracked Footprint', value: `${stationTotal} Stations · ${snapshotLabel} Snaps` },
        { label: 'Telemetry Freshness', value: metrics.londonTime },
      ],
      targetTab: 'live',
      ctaLabel: 'Open Live App Home',
    },
    {
      id: 'why',
      eyebrow: 'Slide 02 · Why We Built It',
      title: 'Answering the Questions Standard Transit Trackers Forget',
      summary:
        'Most transit trackers only tell you what is delayed right now—once an incident clears, its history disappears. We built a persistent pipeline to answer when disruptions started, how long they lasted, which hours fail most, and where delays cluster across London.',
      accentColor: '#DC241F',
      bullets: [
        {
          heading: 'Snapshots + Transitions Together',
          text: 'Minute snapshots measure uptime % while started/changed/resolved events reveal true incident resolution times.',
        },
        {
          heading: 'Beyond Spreadsheet Limits',
          text: 'At ~525,000 rows/year, moving off spreadsheet-only storage into Cloud SQL PostgreSQL avoids cell limits while keeping real-time ingest clean.',
        },
        {
          heading: 'Verifiable Numbers Only',
          text: 'SignalBox delegates all arithmetic to typed backend code & SQL views instead of letting an LLM guess numbers.',
        },
      ],
      specs: [
        { label: 'Core Metric', value: 'MTTR & Failure Hours' },
        { label: 'Recorded Events', value: `${disruptionLabel} Disruptions` },
        { label: 'Auditability', value: '45-Q Eval Benchmark' },
      ],
      targetTab: 'analytics',
      targetHubSection: 'insight',
      ctaLabel: 'See Lead Insight',
    },
    {
      id: 'how',
      eyebrow: 'Slide 03 · How It Was Built',
      title: 'Protected Full-Stack Pipeline with Live Firestore Slide Sync',
      summary:
        'Server-side collectors ingest TfL status snapshots and transition logs every 60 seconds behind an application firewall. Express TypeScript writes to Cloud SQL PostgreSQL while React 19, MapLibre GL, and Firestore real-time listeners keep metrics and slides live.',
      accentColor: '#00782A',
      bullets: [
        {
          heading: 'Server-Side Ingestion + Firewall',
          text: '60-second pulls stay strictly server-side behind Helmet/CSP, rate limits, and verified owner RBAC—with zero secrets exposed in browser bundles.',
        },
        {
          heading: 'Cloud SQL PostgreSQL Warehouse',
          text: 'Drizzle ORM schemas and 5 analytical SQL views compute daily, weekly, hourly, weekday-hour risk, and cause rollups.',
        },
        {
          heading: 'Instant Live Showcase Sync',
          text: 'Live TfL telemetry polls every 60s and Firestore real-time listeners push owner slide updates straight to public viewers without rebuilding.',
        },
      ],
      specs: [
        { label: 'Ingestion Cadence', value: 'Every 60 Seconds' },
        { label: 'Security Posture', value: 'App Firewall + RBAC' },
        { label: 'Last Live Sync', value: metrics.londonTime },
      ],
      targetTab: 'analytics',
      targetHubSection: 'quality',
      ctaLabel: 'Open Data Freshness',
    },
    {
      id: 'page_live',
      eyebrow: 'Slide 04 · Page 1 — Live Status Board',
      title: `${lineTotal} London Underground & Rail Lines with Period-Synced Inspection`,
      summary:
        'Displays live service badges, official line colors, route endpoints, search/status filters, and disrupted-first sorting. Selecting any past range in History syncs the entire board into Historical Period mode.',
      accentColor: '#00782A',
      bullets: [
        {
          heading: 'Non-Disruptive 60s Refresh',
          text: 'Silent background polling preserves user search filters, view mode (Grid vs. Compact), and scroll position.',
        },
        {
          heading: 'Actionable Disruption Parsing',
          text: 'Surfaces closure notices, ticket acceptance instructions, and one-click notice copying on affected lines.',
        },
        {
          heading: 'Last-Known-Good Resilience',
          text: 'Caches recent history locally and shows non-blocking warning notices if an upstream feed temporarily drops.',
        },
      ],
      specs: [
        { label: 'Current State', value: delayedLabel },
        { label: 'Sync Mode', value: 'Live / Period Status' },
        { label: 'Components', value: 'TflLineCard · NetworkStats' },
      ],
      targetTab: 'live',
      ctaLabel: 'Open Live Status Tab',
    },
    {
      id: 'page_map',
      eyebrow: 'Slide 05 · Page 2 — 3D City Transit Map & Street View',
      title: 'MapLibre GL 3D London Cityscape with Official TfL Line Colors',
      summary:
        'Translates live line alerts onto Central London geography using a MapLibre GL 3D city map with extruded buildings, the River Thames, official TfL corridor colors, and animated blue rail streams—paired with a street-level Leaflet overlay.',
      accentColor: '#0098D4',
      bullets: [
        {
          heading: '14 Official TfL Corridors',
          text: 'Switch between TfL Line Colors and City Glow modes across Tube, Elizabeth line, Overground, and DLR routes with live delay emphasis.',
        },
        {
          heading: '3D Cityscape & Rail Streams',
          text: 'Orbits OpenFreeMap 3D extruded buildings, River Thames water polygons, official Roundel markers, and directional rail particle flows.',
        },
        {
          heading: 'Interactive Station Filtering',
          text: `Inspect ${stationTotal} London stations, fly to camera presets, filter by individual line, or isolate only currently disrupted interchanges.`,
        },
      ],
      specs: [
        { label: '3D Engine', value: 'MapLibre GL WebGL' },
        { label: 'Street Map', value: 'Leaflet Interactive' },
        { label: 'Corridor Data', value: 'tflCityMapCorridors.ts' },
      ],
      targetTab: 'map',
      ctaLabel: 'Open 3D City Map',
    },
    {
      id: 'page_history',
      eyebrow: 'Slide 06 · Page 3 — History & Disruptions',
      title: 'Multi-Timeframe Reliability Charts & Incident Duration Logs',
      summary:
        'Turns raw minute snapshots and disruption state transitions into reliability leaderboards across Day, ISO Week, Month, Quarter, Year, and Custom date filters—paired with CSV import and archival export.',
      accentColor: '#751056',
      bullets: [
        {
          heading: 'Good Service & Severity Splits',
          text: 'Breaks every line down into Good Service %, Minor Delays %, Severe/Suspended %, and incident counts.',
        },
        {
          heading: 'Paired Resolution Math',
          text: 'Matches started and resolved events per line to compute accurate mean time to resolution (MTTR) in minutes.',
        },
        {
          heading: 'Cross-Tab Return to Live',
          text: 'Picking any timeframe updates Status Board and Map views simultaneously until you click Return to Live.',
        },
      ],
      specs: [
        { label: 'Warehouse Snapshots', value: snapshotLabel },
        { label: 'Disruption Events', value: disruptionLabel },
        { label: 'CSV Export', value: 'GET /api/export/csv' },
      ],
      targetTab: 'history',
      ctaLabel: 'Open History Tab',
    },
    {
      id: 'page_analytics',
      eyebrow: 'Slide 07 · Page 4 — Data & ML + SQL Workbench',
      title: '6 Data Engineering Modules & Live PostgreSQL Query IDE',
      summary:
        'Combines Lead Insight, Freshness Monitoring, one-time Gemini Cause Labeling, Naive vs. GBDT Forecasting, a 45-question Eval Suite, and a Read-Only SQL Workbench with live schema + stored-value autocomplete.',
      accentColor: '#0019A8',
      bullets: [
        {
          heading: 'AI Cause Classification + Forecast',
          text: 'Labels unique hashed disruption reasons once with Gemini and benchmarks GBDT disruption risk against last week’s baseline.',
        },
        {
          heading: 'Read-Only SQL Workbench',
          text: 'Explore 3 datasets (14 tables/views) with BigQuery backtick support, BEGIN READ ONLY guardrails, 500-row cap, and CSV export.',
        },
        {
          heading: 'Live SQL Autocomplete',
          text: 'Suggests datasets, dot-qualified tables, alias columns, keywords, and actual stored column values as you type.',
        },
      ],
      specs: [
        { label: 'SQL Endpoints', value: '/api/db/schema & query' },
        { label: 'Safety Guard', value: 'READ ONLY · 8s Timeout' },
        { label: 'Autocomplete', value: 'tflSqlAutocomplete.ts' },
      ],
      targetTab: 'analytics',
      targetHubSection: 'sql',
      ctaLabel: 'Open SQL Workbench',
    },
    {
      id: 'page_signalbox',
      eyebrow: 'Slide 08 · Page 5 — SignalBox AI & Security Limits',
      title: 'Tool-Grounded Gemini Assistant with Transparent Safeguards',
      summary:
        'SignalBox answers natural-language transit questions via POST /api/chat by calling typed backend query tools against live, historical, and PostgreSQL data—paired with honest operational tradeoffs and firewall protection.',
      accentColor: '#D47B00',
      bullets: [
        {
          heading: 'Code Does the Math',
          text: 'Gemini invokes deterministic tools (live status, disrupted stations, history range, rankings, ML metrics) so numbers match charts.',
        },
        {
          heading: 'Hardened Production Guardrails',
          text: 'Server-side API keys, CSP/security headers, stripped production sourcemaps, owner-gated writes, and zero-trust Firestore rules.',
        },
        {
          heading: 'Honest Operational Limits',
          text: 'Live figures update on a 60-second poll cycle rather than sub-second streams, and complex queries should still be verified in charts.',
        },
      ],
      specs: [
        { label: 'Chat API', value: 'POST /api/chat' },
        { label: 'Model', value: 'Gemini (Server-Side Key)' },
        { label: 'Verification', value: '45-Question Suite' },
      ],
      isChat: true,
      ctaLabel: 'Launch SignalBox Chat',
    },
  ];
}

export const TflProjectGuide: React.FC<TflProjectGuideProps> = ({
  liveLineCount,
  delayedLineCount = 0,
  stationCount,
  snapshotCount,
  disruptionCount,
  lastUpdated = null,
  initialMode = 'docs',
  onModeChange,
  onNavigateTab,
  onOpenChat,
}) => {
  const { user } = useAuth();
  const isOwner = isVerifiedOwnerUser(user);

  const [viewMode, setViewMode] = useState<GuideViewMode>(initialMode);
  const [activeSlideIdx, setActiveSlideIdx] = useState<number>(0);
  const [shareFeedback, setShareFeedback] = useState<boolean>(false);
  const [activePage, setActivePage] = useState<GuidePageId>('overview');

  // Firestore real-time state
  const [showcaseMeta, setShowcaseMeta] = useState<ShowcaseMeta | null>(null);
  const [slideOverrides, setSlideOverrides] = useState<Record<string, SlideOverride>>({});
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Owner Live Slide Editor & Deploy Status drawers
  const [isEditorOpen, setIsEditorOpen] = useState<boolean>(false);
  const [editorMode, setEditorMode] = useState<'slide' | 'banner'>('slide');
  const [isDeployDrawerOpen, setIsDeployDrawerOpen] = useState<boolean>(false);

  // Draft state for slide override editing
  const [draftEyebrow, setDraftEyebrow] = useState<string>('');
  const [draftTitle, setDraftTitle] = useState<string>('');
  const [draftSummary, setDraftSummary] = useState<string>('');
  const [draftCtaLabel, setDraftCtaLabel] = useState<string>('');
  const [draftBullets, setDraftBullets] = useState<SlideBullet[]>([]);

  // Draft state for live showcase banner editing
  const [draftReleaseTag, setDraftReleaseTag] = useState<string>('Live v2.4');
  const [draftBannerText, setDraftBannerText] = useState<string>('');
  const [draftBannerEnabled, setDraftBannerEnabled] = useState<boolean>(true);

  const [isSavingLive, setIsSavingLive] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setViewMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    const unsubMeta = subscribeToShowcaseMeta(
      (meta) => {
        setShowcaseMeta(meta);
        setSyncNotice(null);
      },
      (msg) => setSyncNotice(msg)
    );
    const unsubSlides = subscribeToSlideOverrides(
      (overrides) => {
        setSlideOverrides(overrides);
        setSyncNotice(null);
      },
      (msg) => setSyncNotice(msg)
    );
    return () => {
      unsubMeta();
      unsubSlides();
    };
  }, []);

  const londonTimeStr = useMemo(() => formatLondonClock(lastUpdated), [lastUpdated]);

  const slides = useMemo<ProjectSlide[]>(() => {
    const baseline = buildBaselineSlides({
      liveLineCount,
      delayedLineCount,
      stationCount,
      snapshotCount,
      disruptionCount,
      londonTime: londonTimeStr,
    });
    return baseline.map((slide) => {
      const override = slideOverrides[slide.id];
      if (!override) return slide;
      return {
        ...slide,
        eyebrow: override.eyebrow || slide.eyebrow,
        title: override.title || slide.title,
        summary: override.summary || slide.summary,
        ctaLabel: override.ctaLabel || slide.ctaLabel,
        bullets: override.bullets.length > 0 ? override.bullets : slide.bullets,
        isLiveSynced: true,
        syncedAtIso: override.updatedAtIso,
      };
    });
  }, [
    liveLineCount,
    delayedLineCount,
    stationCount,
    snapshotCount,
    disruptionCount,
    londonTimeStr,
    slideOverrides,
  ]);

  const currentSlide = slides[activeSlideIdx] || slides[0];

  // Hydrate editor drafts whenever active slide or editor modal opens
  const loadSlideIntoEditor = (slide: ProjectSlide) => {
    setDraftEyebrow(slide.eyebrow);
    setDraftTitle(slide.title);
    setDraftSummary(slide.summary);
    setDraftCtaLabel(slide.ctaLabel);
    setDraftBullets(slide.bullets.slice(0, 3).map((b) => ({ ...b })));
  };

  const openEditor = (tab: 'slide' | 'banner') => {
    setEditorMode(tab);
    setSaveFeedback(null);
    loadSlideIntoEditor(currentSlide);
    setDraftReleaseTag(showcaseMeta?.releaseTag || 'Live v2.4');
    setDraftBannerText(
      showcaseMeta?.bannerText ||
        'MapLibre 3D London City Transit Map with 14 official TfL colors and real-time telemetry is now live.'
    );
    setDraftBannerEnabled(showcaseMeta ? showcaseMeta.enabled : true);
    setIsDeployDrawerOpen(false);
    setIsEditorOpen(true);
  };

  useEffect(() => {
    if (isEditorOpen && editorMode === 'slide') {
      loadSlideIntoEditor(currentSlide);
      setSaveFeedback(null);
    }
  }, [activeSlideIdx, isEditorOpen, editorMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSetViewMode = (mode: GuideViewMode) => {
    setViewMode(mode);
    onModeChange?.(mode);
  };

  useEffect(() => {
    if (viewMode !== 'slides') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight') {
        setActiveSlideIdx((prev) => Math.min(slides.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setActiveSlideIdx((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, slides.length]);

  const handleSharePublicSlides = () => {
    const url = `${window.location.origin}/?tab=slides`;
    if (navigator.share) {
      navigator
        .share({
          title: 'Transport for London — Project Slides',
          text: 'Live London Underground & Rail Telemetry Platform Showcase',
          url,
        })
        .catch(() => {});
      setShareFeedback(true);
      setTimeout(() => setShareFeedback(false), 2200);
    }
  };

  const guardSlideInteraction = (e: React.SyntheticEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }
    e.preventDefault();
  };

  const handleSaveCurrentSlide = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingLive(true);
    setSaveFeedback(null);
    try {
      await saveSlideOverride({
        slideId: currentSlide.id,
        eyebrow: draftEyebrow,
        title: draftTitle,
        summary: draftSummary,
        ctaLabel: draftCtaLabel,
        bullets: draftBullets,
      });
      setSaveFeedback({
        type: 'ok',
        text: 'Saved & live across all viewers on ?tab=slides.',
      });
    } catch (err) {
      setSaveFeedback({
        type: 'err',
        text: formatReadableFirestoreError(err),
      });
    } finally {
      setIsSavingLive(false);
    }
  };

  const handleResetCurrentSlide = async () => {
    setIsSavingLive(true);
    setSaveFeedback(null);
    try {
      await resetSlideOverride(currentSlide.id);
      setSaveFeedback({
        type: 'ok',
        text: 'Slide restored to live telemetry default.',
      });
    } catch (err) {
      setSaveFeedback({
        type: 'err',
        text: formatReadableFirestoreError(err),
      });
    } finally {
      setIsSavingLive(false);
    }
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingLive(true);
    setSaveFeedback(null);
    try {
      await saveShowcaseBanner({
        bannerText: draftBannerText,
        releaseTag: draftReleaseTag,
        enabled: draftBannerEnabled,
      });
      setSaveFeedback({
        type: 'ok',
        text: 'Showcase release banner updated live for all visitors.',
      });
    } catch (err) {
      setSaveFeedback({
        type: 'err',
        text: formatReadableFirestoreError(err),
      });
    } finally {
      setIsSavingLive(false);
    }
  };

  const currentIdx = GUIDE_PAGES.findIndex((p) => p.id === activePage);
  const prevPage = currentIdx > 0 ? GUIDE_PAGES[currentIdx - 1] : null;
  const nextPage = currentIdx < GUIDE_PAGES.length - 1 ? GUIDE_PAGES[currentIdx + 1] : null;
  const currentMeta = GUIDE_PAGES[currentIdx];

  const liveOverrideCount = Object.keys(slideOverrides).length;

  return (
    <div
      className="space-y-5 select-none"
      onCopy={guardSlideInteraction}
      onCut={guardSlideInteraction}
      onDragStart={guardSlideInteraction}
      onContextMenu={guardSlideInteraction}
    >
      {/* Top Showcase Header */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#0019A8] dark:text-blue-400 uppercase tracking-wider mb-1">
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Architecture, Slides &amp; Tab Reference Guide</span>
              <span className="text-slate-300 dark:text-slate-700 font-normal">·</span>
              <span className="font-mono normal-case tracking-normal text-emerald-700 dark:text-emerald-400 tabular-nums">
                Auto-Sync 60s · {londonTimeStr}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
              Transport for London — Full System &amp; Page-by-Page Showcase
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-3xl leading-relaxed">
              Live transit metrics stream automatically every 60 seconds, while slide highlights sync in real time over Firestore without requiring a rebuild.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div
              role="group"
              aria-label="Guide view mode"
              className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              <button
                type="button"
                onClick={() => handleSetViewMode('slides')}
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'slides'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Presentation className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400" />
                <span>Slide Deck (8)</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetViewMode('docs')}
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'docs'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Deep-Dive Docs</span>
              </button>
            </div>

            {isOwner && viewMode === 'slides' && (
              <>
                <button
                  type="button"
                  onClick={() => (isEditorOpen ? setIsEditorOpen(false) : openEditor('slide'))}
                  className="px-4 py-2 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{isEditorOpen ? 'Close Editor' : 'Edit Live Slide'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditorOpen(false);
                    setIsDeployDrawerOpen((prev) => !prev);
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <CloudUpload className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400" />
                  <span>Deploy &amp; Sync</span>
                </button>
              </>
            )}

            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
              <button
                type="button"
                onClick={handleSharePublicSlides}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                {shareFeedback ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Shared</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5 text-slate-500" />
                    <span>Share Slides</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Live Telemetry Summary Strip */}
        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Tracked Lines</div>
            <div className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {liveLineCount || 14}
              <span className="ml-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                · {delayedLineCount > 0 ? `${delayedLineCount} delayed` : 'all normal'}
              </span>
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Stations</div>
            <div className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {stationCount || 87}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Warehouse Snapshots</div>
            <div className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {snapshotCount.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Disruptions Logged</div>
            <div className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {disruptionCount.toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      {/* Live Firestore Showcase Release Banner (visible to all public & LinkedIn visitors) */}
      {showcaseMeta?.enabled && showcaseMeta.bannerText && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-blue-50/70 dark:bg-slate-900 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-800 dark:text-slate-200">
            <span className="font-mono font-bold text-[#0019A8] dark:text-blue-400 uppercase tracking-wider">
              {showcaseMeta.releaseTag}
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-medium leading-relaxed">{showcaseMeta.bannerText}</span>
          </div>
          {showcaseMeta.updatedAtIso && (
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
              Synced {new Date(showcaseMeta.updatedAtIso).toLocaleDateString('en-GB')}
            </span>
          )}
        </div>
      )}

      {syncNotice && isOwner && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          {syncNotice}
        </div>
      )}

      {/* Owner-Only Deploy & Sync Automation Status Panel */}
      {isOwner && isDeployDrawerOpen && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Live Sync &amp; Deployment Automation Status
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                How updates propagate automatically to https://transportforlondon.ai.studio/?tab=slides
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsDeployDrawerOpen(false)}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              aria-label="Close deploy status drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1">
              <div className="font-bold text-slate-900 dark:text-slate-100">
                1. Live TfL Telemetry (Automatic)
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Line counts, active delays, station figures, and warehouse snapshots refresh every 60 seconds with zero re-publish.
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1">
              <div className="font-bold text-slate-900 dark:text-slate-100">
                2. Firestore Slide Updates ({liveOverrideCount} active)
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Any slide text or release banner published via Edit Live Slide syncs straight away to all open public browsers via Firestore listeners.
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1">
              <div className="font-bold text-slate-900 dark:text-slate-100">
                3. Code Bundles &amp; Cloud Run CI/CD
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Click Update in AI Studio to push UI code builds to transportforlondon.ai.studio, or push to main to trigger .github/workflows/deploy-cloudrun.yml.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Owner-Only Live Slide & Banner Editor Drawer */}
      {isOwner && isEditorOpen && viewMode === 'slides' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Live Showcase Editor
              </h3>
              <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => openEditor('slide')}
                  className={`px-3 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                    editorMode === 'slide'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Slide {String(activeSlideIdx + 1).padStart(2, '0')}
                </button>
                <button
                  type="button"
                  onClick={() => openEditor('banner')}
                  className={`px-3 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                    editorMode === 'banner'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Release Banner
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsEditorOpen(false)}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer self-end sm:self-auto"
              aria-label="Close live slide editor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {saveFeedback && (
            <div
              className={`rounded-lg border px-3.5 py-2 text-xs font-medium ${
                saveFeedback.type === 'ok'
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
              }`}
            >
              {saveFeedback.text}
            </div>
          )}

          {editorMode === 'slide' ? (
            <form onSubmit={handleSaveCurrentSlide} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Eyebrow ({draftEyebrow.length}/{SLIDE_SCHEMA_LIMITS.eyebrowMaxLength})
                  </label>
                  <input
                    type="text"
                    required
                    minLength={SLIDE_SCHEMA_LIMITS.eyebrowMinLength}
                    maxLength={SLIDE_SCHEMA_LIMITS.eyebrowMaxLength}
                    value={draftEyebrow}
                    onChange={(e) => setDraftEyebrow(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0019A8]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Action Button Label ({draftCtaLabel.length}/{SLIDE_SCHEMA_LIMITS.ctaMaxLength})
                  </label>
                  <input
                    type="text"
                    required
                    minLength={SLIDE_SCHEMA_LIMITS.ctaMinLength}
                    maxLength={SLIDE_SCHEMA_LIMITS.ctaMaxLength}
                    value={draftCtaLabel}
                    onChange={(e) => setDraftCtaLabel(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0019A8]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Slide Headline ({draftTitle.length}/{SLIDE_SCHEMA_LIMITS.titleMaxLength})
                </label>
                <input
                  type="text"
                  required
                  minLength={SLIDE_SCHEMA_LIMITS.titleMinLength}
                  maxLength={SLIDE_SCHEMA_LIMITS.titleMaxLength}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0019A8]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Executive Summary ({draftSummary.length}/{SLIDE_SCHEMA_LIMITS.summaryMaxLength})
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={SLIDE_SCHEMA_LIMITS.summaryMinLength}
                  maxLength={SLIDE_SCHEMA_LIMITS.summaryMaxLength}
                  value={draftSummary}
                  onChange={(e) => setDraftSummary(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0019A8]"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {draftBullets.map((b, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2"
                  >
                    <input
                      type="text"
                      required
                      maxLength={SLIDE_SCHEMA_LIMITS.bulletHeadingMaxLength}
                      value={b.heading}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftBullets((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, heading: val } : item))
                        );
                      }}
                      placeholder={`Pillar ${idx + 1} heading`}
                      className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-900 dark:text-slate-100"
                    />
                    <textarea
                      rows={3}
                      required
                      maxLength={SLIDE_SCHEMA_LIMITS.bulletTextMaxLength}
                      value={b.text}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftBullets((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, text: val } : item))
                        );
                      }}
                      placeholder="Concise highlight copy"
                      className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300"
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {slideOverrides[currentSlide.id] ? (
                  <button
                    type="button"
                    disabled={isSavingLive}
                    onClick={() => void handleResetCurrentSlide()}
                    className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Slide to Default</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Editing live overlay for slide ID: <code className="font-mono">{currentSlide.id}</code>
                  </span>
                )}

                <button
                  type="submit"
                  disabled={isSavingLive}
                  className="px-5 py-2 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {isSavingLive ? 'Publishing...' : 'Publish Live to Slides'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSaveBanner} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Release Tag ({draftReleaseTag.length}/{SLIDE_SCHEMA_LIMITS.releaseTagMaxLength})
                  </label>
                  <input
                    type="text"
                    required
                    minLength={SLIDE_SCHEMA_LIMITS.releaseTagMinLength}
                    maxLength={SLIDE_SCHEMA_LIMITS.releaseTagMaxLength}
                    value={draftReleaseTag}
                    onChange={(e) => setDraftReleaseTag(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Announcement Banner ({draftBannerText.length}/{SLIDE_SCHEMA_LIMITS.bannerMaxLength})
                  </label>
                  <input
                    type="text"
                    maxLength={SLIDE_SCHEMA_LIMITS.bannerMaxLength}
                    value={draftBannerText}
                    onChange={(e) => setDraftBannerText(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftBannerEnabled}
                    onChange={(e) => setDraftBannerEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-[#0019A8] focus:ring-[#0019A8]"
                  />
                  <span>Show live release banner to public showcase visitors</span>
                </label>

                <button
                  type="submit"
                  disabled={isSavingLive}
                  className="px-5 py-2 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {isSavingLive ? 'Updating...' : 'Publish Live Banner'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* SLIDE DECK PRESENTATION MODE */}
      {viewMode === 'slides' && (
        <div className="space-y-4">
          {/* Top Slide Number & Topic Selector Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {slides.map((sl, idx) => {
              const isSelected = idx === activeSlideIdx;
              return (
                <button
                  key={sl.id}
                  type="button"
                  onClick={() => setActiveSlideIdx(idx)}
                  aria-current={isSelected ? 'step' : undefined}
                  className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#0019A8] dark:border-blue-400 bg-blue-50/80 dark:bg-blue-950/50 shadow-xs ring-1 ring-[#0019A8]/20 dark:ring-blue-400/20'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div
                    className={`text-[10px] font-mono tabular-nums font-semibold flex items-center justify-between gap-1 ${
                      isSelected
                        ? 'text-[#0019A8] dark:text-blue-300'
                        : 'text-slate-400'
                    }`}
                  >
                    <span>Slide {String(idx + 1).padStart(2, '0')}</span>
                    {sl.isLiveSynced && (
                      <span className="text-[9px] text-emerald-600 dark:text-emerald-400">LIVE</span>
                    )}
                  </div>
                  <div className="text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                    {sl.eyebrow.replace(/^Slide \d+ · /, '')}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
            {/* TfL Brand Accent Strip */}
            <div
              className="h-1.5 w-full transition-colors duration-300"
              style={{ backgroundColor: currentSlide.accentColor }}
            />

            <div className="p-6 sm:p-8 lg:p-10 space-y-6">
              {/* Slide Header Row */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#0019A8] dark:text-blue-400">
                    {currentSlide.eyebrow}
                  </span>
                  {currentSlide.isLiveSynced && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                        Live Firestore Sync
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {String(activeSlideIdx + 1).padStart(2, '0')} / {String(slides.length).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentSlide.isChat) {
                        onOpenChat();
                      } else if (currentSlide.targetTab) {
                        onNavigateTab(currentSlide.targetTab, currentSlide.targetHubSection);
                      }
                    }}
                    className="px-4 py-2 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>{currentSlide.ctaLabel}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Slide Title & Summary */}
              <div className="space-y-2.5 max-w-4xl">
                <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50 leading-tight">
                  {currentSlide.title}
                </h3>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  {currentSlide.summary}
                </p>
              </div>

              {/* Slide 3 Key Pillars */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                {currentSlide.bullets.map((b, idx) => (
                  <div
                    key={`${b.heading}-${idx}`}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5"
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                      <span
                        className="w-5 h-5 rounded-md text-[11px] font-mono font-bold text-white inline-flex items-center justify-center shrink-0 tabular-nums"
                        style={{ backgroundColor: currentSlide.accentColor }}
                      >
                        {idx + 1}
                      </span>
                      <span>{b.heading}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {b.text}
                    </p>
                  </div>
                ))}
              </div>

              {/* Slide Bottom Spec Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                {currentSlide.specs.map((sp) => (
                  <div key={sp.label} className="flex items-center justify-between sm:block px-1 py-1">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                      {sp.label}
                    </div>
                    <div className="text-xs sm:text-sm font-mono font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                      {sp.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Slide Controls Footer */}
            <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={activeSlideIdx === 0}
                onClick={() => setActiveSlideIdx((prev) => Math.max(0, prev - 1))}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Previous Slide</span>
              </button>

              <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400">
                Use ← / → arrow keys or select any slide above
              </span>

              <button
                type="button"
                disabled={activeSlideIdx === slides.length - 1}
                onClick={() =>
                  setActiveSlideIdx((prev) => Math.min(slides.length - 1, prev + 1))
                }
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                <span>Next Slide</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DEEP-DIVE DOCUMENTATION MODE (Sidebar + In-Depth Pages) */}
      {viewMode === 'docs' && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-4 xl:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden lg:sticky lg:top-20">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Guide Sections ({GUIDE_PAGES.length})
            </h3>
          </div>
          <nav className="divide-y divide-slate-100 dark:divide-slate-800" aria-label="Project guide pages">
            {GUIDE_PAGES.map((item, idx) => {
              const isSelected = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActivePage(item.id)}
                  className={`w-full px-4 py-3 flex items-start gap-3 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-950/40 border-l-4 border-[#0019A8] dark:border-blue-400'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 border-l-4 border-transparent'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">{item.icon}</div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                        0{idx + 1}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {item.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </nav>
        </aside>

        <article className="lg:col-span-8 xl:col-span-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 space-y-6">
          {/* Page Header + Direct Jump Action */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800">
                {currentMeta.icon}
              </div>
              <div>
                <div className="text-[11px] font-mono text-slate-400 uppercase">
                  Section 0{currentIdx + 1} of 0{GUIDE_PAGES.length}
                </div>
                <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {currentMeta.label}
                </h3>
              </div>
            </div>

            {currentMeta.targetTab && (
              <button
                type="button"
                onClick={() => onNavigateTab(currentMeta.targetTab!)}
                className="px-3.5 py-2 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
              >
                <span>Open {currentMeta.label.replace(' Tab', '')}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
            {currentMeta.isChat && (
              <button
                type="button"
                onClick={onOpenChat}
                className="px-3.5 py-2 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
              >
                <span>Launch SignalBox Chat</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* SECTION 1: WHOLE PROJECT OVERVIEW */}
          {activePage === 'overview' && (
            <div className="space-y-6">
              <div>
                <SectionHeading
                  title="1. Project Mission & Why It Was Built"
                  subtitle="Moving beyond point-in-time transit status into persistent telemetry, analytics, and grounded AI"
                />
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  Standard transit trackers only answer <em>“What is delayed right now?”</em> Once an incident clears, its operational history disappears. <strong>Transport for London</strong> solves this by pairing real-time Underground monitoring with a persistent 60-second Cloud SQL PostgreSQL warehouse, automated SQL rollup views, one-time Gemini disruption classification, disruption probability forecasting, a SQL Query Workbench, and a tool-grounded AI assistant.
                </p>
              </div>

              <div>
                <SectionHeading
                  title="2. End-to-End Architecture & Data Pipeline"
                  subtitle="How telemetry flows from live TfL feeds into PostgreSQL, analytics models, and the React UI"
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100 mb-1.5">
                      <Workflow className="w-4 h-4 text-[#0019A8] dark:text-blue-400" />
                      <span>1. Ingestion &amp; Collector (60s Loop)</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      On startup and every 60 seconds, <code>server.ts</code> and <code>tflCollector.ts</code> pull live line statuses, station map payloads, and historical Status/Disruptions feeds, normalizing line names and London timestamps (<code>Europe/London</code>) and logging every poll into <code>ingestion_runs</code>.
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100 mb-1.5">
                      <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>2. Cloud SQL PostgreSQL Warehouse</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Minute-by-minute snapshots (<code>line_status_snapshots</code>) and transitions (<code>disruption_events</code>) are persisted in Cloud SQL (<code>asia-south1</code>) with Drizzle ORM, powering 5 live SQL views (<code>daily_line_metrics</code>, <code>weekly_line_metrics</code>, <code>hourly_line_metrics</code>, <code>weekday_hour_risk</code>, <code>cause_breakdown</code>).
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100 mb-1.5">
                      <Cpu className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span>3. Enrichment, ML &amp; Evaluation</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Unique disruption descriptions are hashed (<code>reason_hash</code>) and labeled once via Gemini into standard operational categories. A GBDT model forecasts hourly disruption risk against a naive last-week baseline, while a 45-question benchmark evaluates SignalBox accuracy.
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100 mb-1.5">
                      <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      <span>4. Multi-View Presentation Layer</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      React 19 renders the Live Status board, MapLibre GL 3D London City Transit Map with official TfL colors, Leaflet street map, History timeline, Data &amp; ML hub with read-only SQL Workbench, and the SignalBox slide-over chat drawer.
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <SectionHeading
                  title="3. Complete Page &amp; File Directory"
                  subtitle="Click any section on the left to inspect a page in depth"
                />
                <SpecTable
                  rows={[
                    {
                      label: 'Live Status Tab',
                      value: 'TflLineCard.tsx, TflNetworkStats.tsx',
                      detail: 'Displays all 11 Tube lines, severity KPIs, search/status filters, Grid/Compact view, and Historical Period sync override.',
                    },
                    {
                      label: 'Map Tab',
                      value: 'TflStationsMap.tsx, TflCityMap3D.tsx',
                      detail: 'Switches seamlessly between a 3D WebGL London cityscape with extruded buildings & illuminated transit corridors and a tilted Leaflet street map.',
                    },
                    {
                      label: 'History Tab',
                      value: 'TflHistoryView.tsx, tflSheetAnalytics.ts',
                      detail: 'Aggregates minute snapshots across Day/Week/Month/Quarter/Year/Custom ranges with reliability charts and disruption logs.',
                    },
                    {
                      label: 'Data & ML Tab',
                      value: 'TflAnalyticsHub.tsx, TflSqlWorkbench.tsx',
                      detail: 'Hosts Lead Insight, Freshness Monitoring, Gemini Cause Classifier, GBDT Forecast, 45-Q Eval Suite, and SQL Workbench.',
                    },
                    {
                      label: 'SignalBox AI',
                      value: 'TflChatAgent.tsx, tflSignalBoxRunner.ts',
                      detail: 'Server-side Gemini 2.5 Flash assistant equipped with deterministic analytics & PostgreSQL lookup tools.',
                    },
                  ]}
                />
              </div>
            </div>
          )}

          {/* SECTION 2: LIVE STATUS TAB */}
          {activePage === 'live' && (
            <div className="space-y-6">
              <div>
                <SectionHeading
                  title="Live Status &amp; Synced Period Board"
                  subtitle="Real-time health tracking across all 11 London Underground lines with zero-reload 60s updates"
                />
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  The <strong>Live Status</strong> tab is the operational home screen. It tracks every Underground line—Bakerloo, Central, Circle, District, Hammersmith &amp; City, Jubilee, Metropolitan, Northern, Piccadilly, Victoria, and Waterloo &amp; City—using official TfL brand colors and standardized severity states.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-slate-100">
                    Key Capabilities
                  </h4>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span><strong>Disrupted-First Priority Sort:</strong> Automatically surfaces lines experiencing suspensions, closures, or delays above Good Service lines.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span><strong>Ticket Acceptance &amp; Closure Parsing:</strong> Detects bus/National Rail ticket acceptance notices and highlights actionable disruption details.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span><strong>Cross-Tab Period Sync:</strong> Selecting a historical day/week/month in the History tab switches this board into <em>Period Status</em> mode, computing period-specific line performance.</span>
                    </li>
                  </ul>
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-slate-100">
                    Resilience &amp; Refresh Cycle
                  </h4>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <li className="flex items-start gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400 shrink-0 mt-0.5" />
                      <span><strong>60s Silent Polling:</strong> Background interval updates line cards and timestamps without full-page flicker or losing search filters.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400 shrink-0 mt-0.5" />
                      <span><strong>Last-Known-Good Fallback:</strong> If an upstream feed hiccups, previously valid statuses stay visible alongside a non-blocking warning banner.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400 shrink-0 mt-0.5" />
                      <span><strong>Data Quality Header Badge:</strong> Displays live completeness % and newest record age with one-click navigation into Data Freshness monitoring.</span>
                    </li>
                  </ul>
                </div>
              </div>

              <SpecTable
                rows={[
                  {
                    label: 'TflLineCard.tsx',
                    value: 'src/components/TflLineCard.tsx',
                    detail: 'Renders Grid or Compact cards with TfL line color bars, status badges, route endpoints, copy-to-clipboard notice, and expansion controls.',
                  },
                  {
                    label: 'TflNetworkStats.tsx',
                    value: 'src/components/TflNetworkStats.tsx',
                    detail: 'Top KPI strip counting Good Service, Minor Delays, and Severe/Suspended lines plus instant search and status filter controls.',
                  },
                  {
                    label: 'tflLineConfigs.ts',
                    value: 'src/data/tflLineConfigs.ts',
                    detail: 'Canonical line metadata, hex colors, severity ranking helper, and line-name normalization across feeds.',
                  },
                ]}
              />
            </div>
          )}

          {/* SECTION 3: MAP & 3D CITY VIEW TAB */}
          {activePage === 'map' && (
            <div className="space-y-6">
              <div>
                <SectionHeading
                  title="Interactive Station Map &amp; 3D London City View"
                  subtitle="Dual spatial visualization combining extruded 3D London city blocks &amp; illuminated transit corridors with street-level geography"
                />
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  The <strong>Map</strong> tab translates line-level service alerts onto physical Underground stations across London. Rather than a flat list, it offers two interactive perspectives inside a unified shell.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-2">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Mode A: 3D London City Transit Map
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Built with MapLibre GL WebGL (<code>TflCityMap3D.tsx</code>), this renders extruded 3D Central London buildings, River Thames geometry, glowing amber surface arterials, violet Underground tube lines, and animated electric-blue multi-track rail streams.
                  </p>
                  <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1 pt-1">
                    <li>• Switch between <strong>City Glow</strong> and <strong>TfL Line Colors</strong> with live delay highlighting.</li>
                    <li>• Camera presets (Thames View, City &amp; Bank, West End, Top Plan) and station fly-to.</li>
                    <li>• Official TfL Roundel interchange markers and interactive station detail panels.</li>
                  </ul>
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-2">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Mode B: 3D-Tilted Leaflet Street Map
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Built over Leaflet (<code>TflStationsMap.tsx</code>), this overlays 87 major London Underground stations and line-colored polylines onto real London street geography with a toggleable 3D perspective tilt.
                  </p>
                  <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1 pt-1">
                    <li>• Filter by individual Tube line or toggle to show only disrupted stations.</li>
                    <li>• Click any station pin to inspect served lines and current delay reasons.</li>
                    <li>• Syncs automatically with Historical Period mode when exploring past dates.</li>
                  </ul>
                </div>
              </div>

              <SpecTable
                rows={[
                  {
                    label: 'TflCityMap3D.tsx',
                    value: 'MapLibre GL 3D Cityscape',
                    detail: 'Renders OpenFreeMap 3D extruded buildings, Thames water & parks, animated blue rail flows, TfL Roundel symbols, and live station picking.',
                  },
                  {
                    label: 'tflCityMapCorridors.ts',
                    value: 'src/data/tflCityMapCorridors.ts',
                    detail: 'Builds smoothed London transit corridors, multi-track rail fan lanes, animated particle streams, and district labels.',
                  },
                  {
                    label: 'tflStations.ts',
                    value: 'src/data/tflStations.ts',
                    detail: '87 curated London Underground stations with WGS84 coordinates, served lines, and line-to-station status derivation.',
                  },
                ]}
              />
            </div>
          )}

          {/* SECTION 4: HISTORY TAB */}
          {activePage === 'history' && (
            <div className="space-y-6">
              <div>
                <SectionHeading
                  title="History, Multi-Timeframe Analytics &amp; Disruptions Log"
                  subtitle="Minute-by-minute status archives converted into reliability rankings and incident durations"
                />
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  The <strong>History</strong> tab converts raw 60-second snapshots and state-change events into multi-timeframe reliability insights anchored to <code>Europe/London</code> time (correctly handling GMT/BST transitions).
                </p>
              </div>

              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-slate-100">
                  Core Analytical Features
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      6 Timeframe Granularities
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Switch between Day, ISO Week, Month, Quarter, Year, and Custom date ranges—with automatic period sync back to Live Status &amp; Map.
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Reliability Timeline Chart
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Interactive SVG time-series (`TflHistoryTimelineChart.tsx`) plotting Good Service %, disrupted checks, and peak incident buckets.
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Transition Duration Log
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Tracks exact <code>started</code>, <code>changed</code>, and <code>resolved</code> events per line with calculated resolution durations in minutes.
                    </p>
                  </div>
                </div>
              </div>

              <SpecTable
                rows={[
                  {
                    label: 'TflHistoryView.tsx',
                    value: 'src/components/TflHistoryView.tsx',
                    detail: 'Timeframe selector, per-line reliability leaderboard, transition event table, manual CSV/JSON sheet import, and export trigger.',
                  },
                  {
                    label: 'tflSheetAnalytics.ts',
                    value: 'src/utils/tflSheetAnalytics.ts',
                    detail: 'Pure client/shared analytics engine normalizing snapshot rows, computing Good Service %, weekday/hour buckets, and period filters.',
                  },
                  {
                    label: 'GET /api/export/csv',
                    value: 'server.ts -> warehouse.ts',
                    detail: 'Exports the full wide CSV snapshot archive directly from Cloud SQL PostgreSQL for offline spreadsheet or notebook use.',
                  },
                ]}
              />
            </div>
          )}

          {/* SECTION 5: DATA & ML + SQL WORKBENCH TAB */}
          {activePage === 'analytics' && (
            <div className="space-y-6">
              <div>
                <SectionHeading
                  title="Data &amp; ML Engineering Hub + SQL Workbench"
                  subtitle="Six specialized modules covering warehousing, data quality, AI labeling, forecasting, evals, and live SQL"
                />
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  The <strong>Data &amp; ML</strong> tab exposes the underlying data engineering and machine learning pipeline built on Cloud SQL PostgreSQL (<code>asia-south1</code>). Each sub-tab inside Data &amp; ML focuses on a specific engineering proof point:
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {[
                  {
                    id: 'insight' as HubSection,
                    title: '1. Lead Insight',
                    body: 'Computes the single clearest commuter insight across the warehouse: which line and weekday/hour window carries the highest historical disruption probability, backed by weekday_hour_risk SQL views.',
                  },
                  {
                    id: 'quality' as HubSection,
                    title: '2. Data Freshness & Gaps',
                    body: 'Monitors newest record age, poll failure counts from ingestion_runs, per-day snapshot completeness %, and exact missing-minute gaps so “live” metrics remain auditable.',
                  },
                  {
                    id: 'causes' as HubSection,
                    title: '3. Cause Classifier',
                    body: 'Hashes unique free-text disruption notices (reason_hash), runs Gemini once per unseen reason to assign categories (Signal Failure, Staff Shortage, etc.), and supports human verification toggles.',
                  },
                  {
                    id: 'forecast' as HubSection,
                    title: '4. Disruption Forecast',
                    body: 'Benchmarks a Naive Baseline (same weekday & hour last week) against a Gradient Boosted Decision Tree (GBDT) across 264 upcoming line-hour slots, reporting honest Brier Score, Log Loss & Accuracy.',
                  },
                  {
                    id: 'eval' as HubSection,
                    title: '5. SignalBox 45-Q Eval',
                    body: 'Runs a 45-question deterministic ground-truth test suite against SignalBox, recording exact pass/fail rates, tool traces, latency, and concrete failure diagnostics.',
                  },
                  {
                    id: 'sql' as HubSection,
                    title: '6. SQL Workbench + Autocomplete',
                    body: 'Read-only PostgreSQL sandbox organized into 3 datasets (tfl_warehouse, tfl_analytics, tfl_live — 14 tables & views) with live schema browser, autocomplete for tables/columns/stored values, and CSV export.',
                  },
                ].map((sub) => (
                  <div
                    key={sub.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3 bg-slate-50/50 dark:bg-slate-950/40"
                  >
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {sub.title}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        {sub.body}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('analytics', sub.id)}
                      className="text-xs font-semibold text-[#0019A8] dark:text-blue-400 hover:underline inline-flex items-center gap-1 self-start cursor-pointer"
                    >
                      <span>Open {sub.title.replace(/^\d+\.\s*/, '')}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>

              <SpecTable
                rows={[
                  {
                    label: 'GET /api/db/schema',
                    value: 'tflSqlWorkbench.ts',
                    detail: 'Returns all 3 arranged datasets (14 tables/views), live row counts, column PostgreSQL types, and distinct stored values for autocomplete.',
                  },
                  {
                    label: 'POST /api/db/query',
                    value: 'BEGIN READ ONLY + 8s timeout',
                    detail: 'Normalizes BigQuery backticks & dataset prefixes, blocks DML/DDL & users/system tables, and fetches up to 500 rows via a safe SQL cursor.',
                  },
                  {
                    label: 'tflSqlAutocomplete.ts',
                    value: 'src/utils/tflSqlAutocomplete.ts',
                    detail: 'Context-aware editor parser suggesting datasets, dot-qualified tables, table-alias columns, SQL keywords, and live stored cell values.',
                  },
                ]}
              />
            </div>
          )}

          {/* SECTION 6: SIGNALBOX AI ASSISTANT */}
          {activePage === 'signalbox' && (
            <div className="space-y-6">
              <div>
                <SectionHeading
                  title="SignalBox — Grounded Gemini Rail Assistant"
                  subtitle="Function-calling AI analyst locked strictly to verified live, historical, and PostgreSQL metrics"
                />
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  Unlike generic chatbots, <strong>SignalBox</strong> never guesses transit numbers from model memory. Every user question routes through <code>POST /api/chat</code> to a server-side Gemini 2.5 Flash tool-calling loop that invokes deterministic backend query functions before formulating an answer.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <Terminal className="w-4 h-4 text-[#0019A8] dark:text-blue-400" />
                  <span>Deterministic Tool Suite Executed by SignalBox</span>
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300 pt-1">
                  <li>• <code>get_live_status</code> — live status, severity &amp; reason per line</li>
                  <li>• <code>get_disrupted_stations</code> — impacted stations &amp; served lines</li>
                  <li>• <code>query_history_range</code> — London date/week/month reliability stats</li>
                  <li>• <code>get_disruption_events</code> — transition logs &amp; resolution times</li>
                  <li>• <code>get_line_reliability_ranking</code> — network-wide Good Service % leaderboard</li>
                  <li>• <code>get_ml_warehouse_metrics</code> — data quality, cause labels &amp; forecast summaries</li>
                </ul>
              </div>

              <SpecTable
                rows={[
                  {
                    label: 'TflChatAgent.tsx',
                    value: 'src/components/TflChatAgent.tsx',
                    detail: 'Slide-over chat drawer accessible from any tab, complete with starter prompts, markdown formatting, and keyboard accessibility.',
                  },
                  {
                    label: 'tflSignalBoxRunner.ts',
                    value: 'src/services/tflSignalBoxRunner.ts',
                    detail: 'Builds dataset coverage context, executes multi-step Gemini function-calling loops, and enforces strict numeric grounding.',
                  },
                  {
                    label: 'tflEvalSuite.ts',
                    value: 'src/services/tflEvalSuite.ts',
                    detail: '45-question automated evaluation benchmark verifying SignalBox answers against ground-truth computations stored in eval_case_results.',
                  },
                ]}
              />
            </div>
          )}

          {/* Bottom Prev / Next Reader Navigation */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            {prevPage ? (
              <button
                type="button"
                onClick={() => setActivePage(prevPage.id)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{prevPage.label}</span>
              </button>
            ) : (
              <div />
            )}

            {nextPage && (
              <button
                type="button"
                onClick={() => setActivePage(nextPage.id)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>{nextPage.label}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </article>
      </div>
      )}
    </div>
  );
};
