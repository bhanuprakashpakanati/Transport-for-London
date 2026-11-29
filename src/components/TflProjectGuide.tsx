import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  ExternalLink,
  History as HistoryIcon,
  Layers,
  MapPin,
  Presentation,
  ShieldCheck,
  Terminal,
  Workflow,
} from 'lucide-react';
import type { HubSection } from './TflAnalyticsHub';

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
  stationCount: number;
  snapshotCount: number;
  disruptionCount: number;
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
    label: 'Map & 3D Cutaway Tab',
    subtitle: 'WebGL strata & 3D-tilted Leaflet',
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
  id: string;
  eyebrow: string;
  title: string;
  summary: string;
  accentColor: string;
  bullets: Array<{ heading: string; text: string }>;
  specs: Array<{ label: string; value: string }>;
  targetTab?: 'live' | 'map' | 'history' | 'analytics';
  targetHubSection?: HubSection;
  isChat?: boolean;
  ctaLabel: string;
}

const PROJECT_SLIDES: ProjectSlide[] = [
  {
    id: 'what',
    eyebrow: 'Slide 01 · What Was Built',
    title: 'Transport for London — Real-Time & Historical Telemetry Platform',
    summary:
      'An end-to-end London Underground telemetry product built in Google AI Studio that pairs live network status with minute-level historical analytics, 3D spatial views, SQL warehousing, ML forecasting, and a grounded AI assistant.',
    accentColor: '#0019A8',
    bullets: [
      {
        heading: 'Operational Live Board',
        text: 'Tracks all 11 Tube lines on a 60s refresh cycle with disrupted-first sorting and ticket acceptance alerts.',
      },
      {
        heading: '3D Cutaway & Street Map',
        text: 'Inspect station delays across 5 underground depth strata in WebGL (Three.js) and on a tilted Leaflet map.',
      },
      {
        heading: 'Warehouse, ML & Grounded AI',
        text: 'Cloud SQL PostgreSQL rollups, Gemini cause classification, GBDT forecasting, SQL Workbench, and SignalBox chat.',
      },
    ],
    specs: [
      { label: 'Built With', value: 'Google AI Studio' },
      { label: 'Coverage', value: '11 Lines · 87 Stations' },
      { label: 'Database', value: 'Cloud SQL PostgreSQL' },
    ],
    targetTab: 'live',
    ctaLabel: 'Open Live App Home',
  },
  {
    id: 'why',
    eyebrow: 'Slide 02 · Why We Built It',
    title: 'Answering the Questions Standard Transit Trackers Forget',
    summary:
      'Most transit trackers only tell you what is delayed right now—once an incident clears, its history disappears. We built a persistent pipeline to answer when disruptions started, how long they lasted, which hours fail most, and where delays sit underground.',
    accentColor: '#DC241F',
    bullets: [
      {
        heading: 'Snapshots + Transitions Together',
        text: 'Minute snapshots measure uptime % while started/changed/resolved events reveal true incident resolution times.',
      },
      {
        heading: 'Beyond Spreadsheet Limits',
        text: 'At ~525,000 rows/year, moving off Google Sheets alone into PostgreSQL avoids cell caps while preserving Sheets as a clean feed/viewer.',
      },
      {
        heading: 'Verifiable Numbers Only',
        text: 'SignalBox delegates all arithmetic to typed backend code & SQL views instead of letting an LLM guess numbers.',
      },
    ],
    specs: [
      { label: 'Core Question', value: 'MTTR & Failure Hours' },
      { label: 'Timezone', value: 'Europe/London Synced' },
      { label: 'Auditability', value: '45-Q Eval Benchmark' },
    ],
    targetTab: 'analytics',
    targetHubSection: 'insight',
    ctaLabel: 'See Lead Insight',
  },
  {
    id: 'how',
    eyebrow: 'Slide 03 · How It Was Built',
    title: 'Google Sheets, Apps Script, Cloud SQL & React Full-Stack Pipeline',
    summary:
      'Google Sheets and Google Apps Script collect TfL status snapshots and transition logs every minute as JSON feeds. An Express TypeScript backend ingests them into Cloud SQL PostgreSQL and serves React 19, Three.js, Leaflet, and Gemini.',
    accentColor: '#00782A',
    bullets: [
      {
        heading: 'Google Sheets + Apps Script',
        text: '60-second scheduled pulls write minute-level Status snapshots and Disruption transitions and expose simple JSON endpoints.',
      },
      {
        heading: 'Cloud SQL PostgreSQL Warehouse',
        text: 'Drizzle ORM schemas and 5 analytical SQL views compute daily, weekly, hourly, weekday-hour risk, and cause rollups.',
      },
      {
        heading: 'Shared London Calendar Keys',
        text: 'Client (tflSheetAnalytics.ts) and server (tflServerAnalytics.ts) share identical Europe/London bucketing so charts and AI agree.',
      },
    ],
    specs: [
      { label: 'Ingestion Cadence', value: 'Every 60 Seconds' },
      { label: 'SQL Objects', value: '3 Datasets · 14 Tables' },
      { label: 'Server Runtime', value: 'Express + Node 22' },
    ],
    targetTab: 'analytics',
    targetHubSection: 'quality',
    ctaLabel: 'Open Data Freshness',
  },
  {
    id: 'page_live',
    eyebrow: 'Slide 04 · Page 1 — Live Status Board',
    title: 'All 11 London Underground Lines with Period-Synced Inspection',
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
        text: 'Caches recent history locally and shows non-blocking warning banners if an upstream feed temporarily drops.',
      },
    ],
    specs: [
      { label: 'Components', value: 'TflLineCard · NetworkStats' },
      { label: 'Sync Mode', value: 'Live / Period Status' },
      { label: 'Header Health', value: 'Completeness & Age' },
    ],
    targetTab: 'live',
    ctaLabel: 'Open Live Status Tab',
  },
  {
    id: 'page_map',
    eyebrow: 'Slide 05 · Page 2 — Map & WebGL 3D Cutaway',
    title: '5 Subterranean Depth Strata + 3D-Tilted London Street Map',
    summary:
      'Translates line alerts onto 87 Underground stations across two visualizers: a true Three.js WebGL geological cutaway from the River Thames down to Crossrail tunnels, and a tilted Leaflet street map.',
    accentColor: '#0098D4',
    bullets: [
      {
        heading: '5 Underground Depth Layers',
        text: 'Separates Surface, Sub-Surface, Upper Deep Tube, Lower Deep Tube, and Crossrail with an interactive Explode Strata slider.',
      },
      {
        heading: 'Interactive 3D Raycasting',
        text: 'Orbit, pick camera presets, and click glowing station beacons to inspect impacted interchange lines.',
      },
      {
        heading: 'Street Geography Overlay',
        text: 'Switch to Leaflet mode to filter stations by individual line or isolate only currently disrupted stations.',
      },
    ],
    specs: [
      { label: '3D Engine', value: 'Three.js WebGL' },
      { label: 'Street Map', value: 'Leaflet 3D-Tilted' },
      { label: 'Station Topology', value: 'tflCutawayTopology.ts' },
    ],
    targetTab: 'map',
    ctaLabel: 'Open Map & 3D Tab',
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
        text: 'Picking any timeframe updates Status Board, Map, and 3D views simultaneously until you click Return to Live.',
      },
    ],
    specs: [
      { label: 'Timeframes', value: '6 Granularities' },
      { label: 'Timeline Chart', value: 'TflHistoryTimelineChart' },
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
    eyebrow: 'Slide 08 · Page 5 — SignalBox AI & Honest Limits',
    title: 'Tool-Grounded Gemini Assistant with Transparent Tradeoffs',
    summary:
      'SignalBox answers natural-language transit questions via POST /api/chat by calling typed backend query tools against live, historical, and PostgreSQL data—paired with honest reporting of accuracy and data-refresh limits.',
    accentColor: '#D47B00',
    bullets: [
      {
        heading: 'Code Does the Math',
        text: 'Gemini invokes deterministic tools (live status, disrupted stations, history range, rankings, ML metrics) so numbers match charts.',
      },
      {
        heading: 'Measured via 45-Q Eval Suite',
        text: 'Benchmarked against ground-truth pandas/code answers with logged pass/fail diagnostics in eval_case_results.',
      },
      {
        heading: 'Honest Operational Limits',
        text: 'Live figures update on a 60-second sheet/poll cycle rather than sub-second streams, and complex queries should still be verified in charts.',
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

export const TflProjectGuide: React.FC<TflProjectGuideProps> = ({
  liveLineCount,
  stationCount,
  snapshotCount,
  disruptionCount,
  initialMode = 'docs',
  onModeChange,
  onNavigateTab,
  onOpenChat,
}) => {
  const [viewMode, setViewMode] = useState<GuideViewMode>(initialMode);
  const [activeSlideIdx, setActiveSlideIdx] = useState<number>(0);
  const [copiedSlideUrl, setCopiedSlideUrl] = useState<boolean>(false);
  const [activePage, setActivePage] = useState<GuidePageId>('overview');

  useEffect(() => {
    setViewMode(initialMode);
  }, [initialMode]);

  const handleSetViewMode = (mode: GuideViewMode) => {
    setViewMode(mode);
    onModeChange?.(mode);
  };

  useEffect(() => {
    if (viewMode !== 'slides') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight') {
        setActiveSlideIdx((prev) => Math.min(PROJECT_SLIDES.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setActiveSlideIdx((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode]);

  const handleCopyPublicSlidesLink = () => {
    const url = `${window.location.origin}/?tab=slides`;
    navigator.clipboard.writeText(url).catch(() => {});
    setCopiedSlideUrl(true);
    setTimeout(() => setCopiedSlideUrl(false), 2200);
  };

  const currentSlide = PROJECT_SLIDES[activeSlideIdx];
  const currentIdx = GUIDE_PAGES.findIndex((p) => p.id === activePage);
  const prevPage = currentIdx > 0 ? GUIDE_PAGES[currentIdx - 1] : null;
  const nextPage = currentIdx < GUIDE_PAGES.length - 1 ? GUIDE_PAGES[currentIdx + 1] : null;
  const currentMeta = GUIDE_PAGES[currentIdx];

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0019A8] dark:text-blue-400 uppercase tracking-wider mb-1">
              <BookOpen className="w-3.5 h-3.5" />
              <span>Architecture, Slides &amp; Tab Reference Guide</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
              Transport for London — Full System &amp; Page-by-Page Showcase
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-3xl">
              Switch between an interactive 8-slide project presentation or deep-dive engineering documentation for every individual tab.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
            <div
              role="group"
              aria-label="Guide view mode"
              className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              <button
                type="button"
                onClick={() => handleSetViewMode('slides')}
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer ${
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
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'docs'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Deep-Dive Docs</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopyPublicSlidesLink}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {copiedSlideUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Slides Link Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>Copy Slides Link</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Tube Lines</div>
            <div className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {liveLineCount || 11}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Stations</div>
            <div className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {stationCount || 87}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Snapshots</div>
            <div className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {snapshotCount.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Disruptions</div>
            <div className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {disruptionCount.toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      {/* SLIDE DECK PRESENTATION MODE */}
      {viewMode === 'slides' && (
        <div className="space-y-4">
          {/* Top Slide Number & Topic Selector Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {PROJECT_SLIDES.map((sl, idx) => {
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
                    className={`text-[10px] font-mono tabular-nums font-semibold ${
                      isSelected
                        ? 'text-[#0019A8] dark:text-blue-300'
                        : 'text-slate-400'
                    }`}
                  >
                    Slide {String(idx + 1).padStart(2, '0')}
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
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#0019A8] dark:text-blue-400">
                  {currentSlide.eyebrow}
                </span>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {String(activeSlideIdx + 1).padStart(2, '0')} / {String(PROJECT_SLIDES.length).padStart(2, '0')}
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
                    className="px-3.5 py-1.5 rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
                    key={b.heading}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5"
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                      <span
                        className="w-5 h-5 rounded-md text-[11px] font-mono font-bold text-white inline-flex items-center justify-center shrink-0"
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
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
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
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Previous Slide</span>
              </button>

              <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400">
                Use ← / → arrow keys or select any slide above
              </span>

              <button
                type="button"
                disabled={activeSlideIdx === PROJECT_SLIDES.length - 1}
                onClick={() =>
                  setActiveSlideIdx((prev) => Math.min(PROJECT_SLIDES.length - 1, prev + 1))
                }
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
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
                      React 19 renders the Live Status board, 3D WebGL Isometric Cutaway, 3D-tilted Leaflet street map, History timeline, Data &amp; ML hub with a read-only SQL Workbench + autocomplete, and the SignalBox slide-over chat drawer.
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
                      value: 'TflStationsMap.tsx, TflIsometricCutaway3D.tsx',
                      detail: 'Switches seamlessly between a Three.js subterranean depth cutaway and a tilted Leaflet street map covering 87 Tube stations.',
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

          {/* SECTION 3: MAP & 3D CUTAWAY TAB */}
          {activePage === 'map' && (
            <div className="space-y-6">
              <div>
                <SectionHeading
                  title="Interactive Station Map &amp; WebGL 3D Cutaway"
                  subtitle="Dual spatial visualization combining underground depth strata with tilted street-level geography"
                />
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  The <strong>Map</strong> tab translates line-level service alerts onto physical Underground stations across London. Rather than a flat list, it offers two interactive perspectives inside a unified shell.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-2">
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Mode A: True WebGL 3D Isometric Cutaway
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Built with Three.js (<code>TflIsometricCutaway3D.tsx</code>), this renders London’s underground network across realistic geological depth layers: Surface, Sub-Surface (Circle/District/Metropolitan/H&amp;C), Upper Deep Tube (Victoria/Piccadilly/Bakerloo/Waterloo &amp; City), Lower Deep Tube (Central/Jubilee/Northern), and Crossrail stratum.
                  </p>
                  <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1 pt-1">
                    <li>• Interactive <strong>Exploded Strata Slider</strong> separates vertical depth layers.</li>
                    <li>• 3D orbit controls, preset camera angles, and raycasted station picking.</li>
                    <li>• Animated status beacons pulse on disrupted interchanges.</li>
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
                    label: 'TflIsometricCutaway3D.tsx',
                    value: 'Three.js WebGL Scene',
                    detail: 'Manages WebGLRenderer, isometric orthographic/perspective camera transitions, strata slabs, tunnel splines, and click raycasting.',
                  },
                  {
                    label: 'tflCutawayTopology.ts',
                    value: 'src/data/tflCutawayTopology.ts',
                    detail: 'Maps stations to geological strata depths and builds 3D spline paths connecting stations along each Underground line.',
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
