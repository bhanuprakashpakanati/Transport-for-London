import React, { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  ExternalLink,
  History as HistoryIcon,
  Layers,
  MapPin,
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

interface TflProjectGuideProps {
  liveLineCount: number;
  stationCount: number;
  snapshotCount: number;
  disruptionCount: number;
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

export const TflProjectGuide: React.FC<TflProjectGuideProps> = ({
  liveLineCount,
  stationCount,
  snapshotCount,
  disruptionCount,
  onNavigateTab,
  onOpenChat,
}) => {
  const [activePage, setActivePage] = useState<GuidePageId>('overview');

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
              <span>Architecture &amp; Tab Reference Guide</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
              Transport for London — Full System &amp; Page-by-Page Deep Dive
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-3xl">
              Explore the complete end-to-end telemetry architecture, Cloud SQL PostgreSQL warehouse, ML models, and detailed engineering breakdowns for every individual tab in this application.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0 tabular-nums">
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
      </div>

      {/* Main Layout: Sidebar Page Selector + In-Depth Content Pane */}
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
    </div>
  );
};
