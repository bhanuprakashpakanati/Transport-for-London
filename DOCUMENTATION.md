# Transport for London — Architecture, Features & Engineering Documentation

This document records **what** was built in the **Transport for London** application, **how** each subsystem was implemented, and **why** key architectural and UX decisions were made.

---

## 1. Executive Summary

**Transport for London** is a full-stack web application for monitoring real-time London Underground line health, inspecting station-level impacts on both a **True WebGL 3D Isometric Cutaway** and a **3D-tilted Leaflet Street Map**, analyzing minute-by-minute historical performance from Google Sheets (**Status** & **Disruptions** pages), and querying the entire live + historical dataset through **SignalBox**, a grounded Gemini AI rail assistant.

---

## 2. What We Developed

### A. Live & Synced Period Status Board (`Live Status` / `Period Status`)
- **Real-Time Line Cards (`src/components/TflLineCard.tsx`)**: Displays all 11 standard London Underground lines with official TfL corporate colors, terminal routes, live status badges (`Good Service`, `Minor Delays`, `Part Closure`, `Severe Delays`, `Suspended`), disruption notices, copy-to-clipboard buttons, and ticket-acceptance detection.
- **Network KPI Summary & Filters (`src/components/TflNetworkStats.tsx`)**: Live counts of Good Service, Minor Delays, and Severe/Suspended lines, plus Disrupted-first priority sorting, text search, status filtering, and Grid vs. Compact list view toggles.
- **60-Second Auto-Refresh & Resilience (`src/App.tsx`)**: Polls live, map, and sheet endpoints every 60 seconds without reloading the page. Preserves last-known-good telemetry with non-blocking warning banners if an upstream endpoint temporarily fails, and caches snapshots in `localStorage`.

### B. Multi-Timeframe History & Disruptions Explorer (`History`)
- **Dual Google Sheet Ingestion (`src/utils/tflSheetAnalytics.ts`, `src/components/TflHistoryView.tsx`)**:
  - **Status Sheet (`?status=3650`)**: Wide minute-by-minute snapshots (`timestamp_utc`, `date_london`, `time_london`, `weekday`, `hour_london`, `snapshot_id`, and one column per Tube line).
  - **Disruptions Sheet (`?disruptions=3650`)**: Transition log (`started`, `changed`, `resolved`) with `severity_code`, `reason`, `disruption_category`, `disruption_description`, `closure_text`, and `status_since_utc`, plus computed incident resolution durations.
- **6 Timeframe Granularities & Line Isolation**:
  - **Exact Day**, **Weekly** (ISO weeks), **Monthly**, **Quarterly**, **Yearly**, and **Custom Date Range**, combinable with **All Lines** or any individual Tube line.
- **Visualizations & Export**:
  - 4 KPI summary cards (Good Service %, Status Check count, Disruption events + average resolution duration, Best/Most Disrupted line).
  - Adaptive stacked reliability bar chart (Hourly for Exact Day, Daily for Week/Month/Quarter/Custom, Monthly for Yearly).
  - Line-by-Line Performance Matrix table, Exact-Day interactive timeline strip (`src/components/TflHistoryTimelineChart.tsx`), `hour_london` & `weekday` reliability profiles, searchable Disruptions Transition Log, CSV import (`parseSheetCsvText` supporting wide Status, Disruptions, and long History CSVs), and CSV performance export.

### C. Automatic Cross-Tab Period Synchronization (`src/App.tsx`)
- Selecting or changing any timeframe, date, or line in **History** automatically switches **Live Status** (becoming **Period Status**) and **Map** (**3D Cutaway** & **Street Map**) to display telemetry computed for that exact selected period via `buildPeriodLineStatuses()`.
- **Global Synced Period Banner & Header Badge**: Shows the active period label, snapshot/disruption counts, and single-click **Change Dates**, **Show All Lines**, and **Return to Live** controls so users never confuse historical views with live service.
- Initial load always starts in **LIVE** mode until a user explicitly chooses dates or filters in History.

### D. Map Page: 3D Isometric Depth Cutaway & Street Map (`src/components/TflStationsMap.tsx`)
- **Dual Mode Switcher (`3D Cutaway` | `Street Map`)**: Switches seamlessly between a Three.js WebGL geological cutaway and a 3D perspective Leaflet street map while keeping the Leaflet DOM mounted (`hidden` + `invalidateSize()`) to preserve zoom and pan state.
- **True WebGL 3D Isometric Cutaway (`src/components/TflIsometricCutaway3D.tsx`, `src/data/tflCutawayTopology.ts`)**:
  - **5 Geological Depth Strata**: Surface & Thames (`0m`: DLR, Overground), Sub-Surface (`-10m`: Circle, District, Metropolitan, H&C), Upper Tube (`-24m`: Bakerloo, Central, Victoria, W&C), Deep Tube (`-36m`: Northern, Piccadilly, Jubilee), and Crossrail (`-48m`: Elizabeth line), complete with soil cross-section walls and River Thames water channel.
  - **Live Status Tunnel Glow & Procedural Tube Trains**: Tunnels glow amber/red or dim slate (`Unknown`) based on live or synced historical period status; multi-car procedural Tube trains run at normal speed (`1.0x`), reduced speed (`0.35x` on Minor Delays), or stop (`0x` on Severe/Suspended/Unknown).
  - **Interactive Station Shafts**: Vertical shafts with per-line depth collars and status beacons on raycast Layer 1, supporting hover tooltips, click-to-inspect details, station search with smooth damped camera fly-to, **Exploded Depth** slider (`0–100%`), Surface Mode (`Glass` / `Solid` / `Grid`), Camera Presets (`Isometric`, `Cross-Section`, `Top`), and Line Isolation filters.
- **Leaflet Street Map**: Volumetric 3D-extruded CSS markers, animated radar pulses on disrupted stations, 3D tilt/bearing controls, and 3 basemaps (`Classic`, `Voyager`, `Modern Light`).

### E. SignalBox — Grounded AI Rail Assistant (`src/components/TflChatAgent.tsx`, `server.ts`, `tflServerAnalytics.ts`)
- **Custom Identity & Controls**: Named **SignalBox** with a custom London Tube train emblem (`src/components/TflTrainLogo.tsx`), **Stop** button (`AbortController` cancelling in-flight requests and restoring the prompt for immediate revision), and inline **Edit** buttons on past user messages that branch/rerun the conversation cleanly.
- **Server-Side Grounding & 5 Gemini Function Tools**: Runs via `POST /api/chat` using `@google/genai` (`gemini-4-hydrogen` with `gemini-3.1-flash-lite` fallback and retry backoff), merging server-fetched live/sheet feeds with client station/CSV context and exposing 5 deterministic analytics tools:
  1. `get_live_line_status`
  2. `query_performance_analytics`
  3. `query_disruption_events`
  4. `lookup_status_snapshots`
  5. `query_stations_and_routes`

---

## 3. Architecture & Technology Stack

| Layer | Technology / Pattern | Purpose |
| :--- | :--- | :--- |
| **Frontend UI** | React 19, TypeScript, Tailwind CSS v4, Lucide Icons | Modular functional components, dark/light theme, responsive layouts |
| **3D Visualization** | Three.js (`OrbitControls`, `RoomEnvironment`, `CatmullRomCurve3`, `TubeGeometry`) | Interactive WebGL geological cutaway, tunnels, trains, and shafts |
| **2D/2.5D Street Map** | Leaflet + CSS 3D Perspective (`rotateX` / `rotateZ`) | Street-level Tube station pins, popups, and basemaps |
| **Backend Server** | Node.js + Express (`server.ts`) + `tsx` + Vite middleware (port `3000`) | Serves SPA, keeps `GEMINI_API_KEY` server-side, runs tool-calling chat API |
| **AI & Tooling** | `@google/genai` (`gemini-4-hydrogen`) + `tflServerAnalytics.ts` | Multi-round function calling over verified live and sheet records |
| **Data Feeds** | Google Apps Script endpoints + local CSV import + `localStorage` cache | Live TfL status, 60s Status & Disruptions sheets, and offline resilience |

---

## 4. How We Did It (Implementation Details)

1. **Canonical Normalization in `Europe/London` Timezone**:
   - Both `src/utils/tflSheetAnalytics.ts` (client) and `tflServerAnalytics.ts` (server) parse timestamps using `Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London' })` to derive exact `dateLondon`, `timeLondon`, `weekday`, `hourLondon`, `isoWeek`, `monthKey`, `quarterKey`, and `yearKey` keys, ensuring client charts and SignalBox AI answers agree 100%.
   - Line names (`waterloo-city`, `hammersmith_city`, `central`, etc.) are standardized via `normalizeLineName()` so wide Status columns, Disruptions rows, Map feeds, and 3D topologies join reliably.
2. **Defensive Sorting & Safe Fallbacks**:
   - Fixed runtime `TypeError` crashes (such as sorting lines when `a.line` could be undefined) via safe string normalization `(a.line || '').localeCompare(b.line || '')`.
   - When the Google Apps Script `?map=1` endpoint hits its Apps Script cache size limit, `deriveStationsFromLines()` in `src/data/tflStations.ts` projects active line statuses onto 70+ curated London Underground stations (`CORE_LONDON_STATIONS`) so Map and 3D Cutaway views remain populated.
3. **3D Coordinate Compression & Zero-GC Animation Loop**:
   - `latLonToSceneXZ()` in `src/data/tflCutawayTopology.ts` uses linear scaling in Zone 1 (`maxLinearRadius = 11.5`) and smooth `Math.tanh` soft-knee compression for outer branches so central interchanges stay legible while outer termini fit inside the geological slab.
   - `TflIsometricCutaway3D.tsx` uses a single WebGL context synchronized via React mutable refs (`rebuildStationsRef`, `syncLiveTelemetryRef`) so 60-second refreshes or History period switches update tunnel glow, train speed, and beacons without resetting the user's camera orbit.
4. **Lifted Shared State for Cross-Tab Sync**:
   - Moved `timeframeSelection`, `historyLineFilter`, and `isPeriodFilterActive` into `src/App.tsx`, deriving `periodTelemetry` (`buildPeriodLineStatuses`) and `periodStations` (`deriveStationsFromLines`) dynamically and passing `activeNetworkLines` / `activeNetworkStations` into Status cards, `TflNetworkStats`, `TflStationsMap`, and `TflIsometricCutaway3D`.
5. **Server-Side Tool-Calling Pipeline (`server.ts`)**:
   - `/api/chat` refreshes cached upstream feeds (20s server TTL), merges any client-imported CSV archives, injects dataset coverage metadata into the system prompt, and runs up to 6 tool-execution rounds (`runGroundedChatWithTools`) before returning the final verified answer.

---

## 5. Why We Did It (Design & Engineering Rationale)

| Decision | Why We Chose This Approach |
| :--- | :--- |
| **Separate Status & Disruptions Sheets + Client CSV Import** | Wide Status snapshots measure reliability percentages across time, while the Disruptions sheet captures exact transition events (`started`/`changed`/`resolved`), reasons, and durations. Combining both gives complete coverage, and CSV import allows inspecting exported archives (`Transport_for_London_History_Sheet`) offline. |
| **60-Second Background Polling (Without Page Reload)** | Matches the live Google Sheet's 1-minute update cadence while preserving active UI selections, search queries, 3D camera angles, and Leaflet pan/zoom state. |
| **Server-Side AI Proxy + 5 Deterministic Tools (Instead of Prompt-Stuffing)** | Keeps `GEMINI_API_KEY` secure on the server and prevents LLM arithmetic hallucinations by forcing the model to invoke `query_performance_analytics`, `lookup_status_snapshots`, `query_disruption_events`, and `query_stations_and_routes` over thousands of rows. |
| **Stop & Edit Inside SignalBox** | Long multi-tool analytical queries can be interrupted mid-flight (`AbortController`), restoring the user's prompt so they can refine questions or branch from an earlier message without losing thread clarity. |
| **Dual `3D Cutaway` + `Street Map` (Keeping Leaflet Mounted)** | A WebGL geological cutaway reveals Underground depth tiers (sub-surface vs. deep-bore vs. Crossrail) impossible to see on a 2D map, while Leaflet provides street-level geographic context. Hiding rather than unmounting Leaflet prevents WebGL/DOM thrashing and preserves map viewport state. |
| **Explicit Activation Flag (`isPeriodFilterActive`) for Cross-Tab Sync** | Automatically syncing Status and Map the moment a user picks dates in History makes multi-tab investigation effortless, while defaulting to `false` on initial page load ensures the dashboard opens on real-time live conditions and offers an immediate **Return to Live** escape hatch. |

---

## 6. Key Project Files

- `src/App.tsx` — Root dashboard state, 60s refresh loop, cross-tab History period synchronization, header & synced period banner.
- `src/data/tflLineConfigs.ts` — Upstream Google Apps Script URLs, TfL brand palette, `normalizeLineName()`, `getStatusSeverity()`, `getStationColor()`.
- `src/data/tflStations.ts` — Core London Underground station dataset and `deriveStationsFromLines()`.
- `src/data/tflCutawayTopology.ts` — 5 geological strata definitions, River Thames coordinates, `latLonToSceneXZ()`, and multi-branch tunnel sequences.
- `src/utils/tflSheetAnalytics.ts` — Timezone-safe normalization, CSV parser, multi-timeframe aggregations, and `buildPeriodLineStatuses()`.
- `src/components/TflHistoryView.tsx` & `src/components/TflHistoryTimelineChart.tsx` — Multi-timeframe analytics workbench, charts, performance matrix, and disruption log.
- `src/components/TflStationsMap.tsx` & `src/components/TflIsometricCutaway3D.tsx` — Dual-mode Map container, Three.js WebGL cutaway, and Leaflet 3D-perspective street map.
- `src/components/TflLineCard.tsx`, `src/components/TflNetworkStats.tsx`, `src/components/TflStatusBadge.tsx` — Line status board UI and historical period metrics display.
- `src/components/TflChatAgent.tsx` & `src/components/TflTrainLogo.tsx` — SignalBox chat drawer, Stop/Edit workflow, and custom London train SVG emblem.
- `server.ts` & `tflServerAnalytics.ts` — Express server, Vite integration, server cache, Gemini API proxy, and 5 analytical function-calling tools.

---

## 7. Data Engineering, Monitoring, Evaluation & ML Forecast Upgrades

### 1. Cloud SQL PostgreSQL Warehouse (`src/db/schema.ts`, `src/db/warehouse.ts`, `src/services/tflCollector.ts`)
- **What & How**: Moved minute-level storage off Google Sheets into **Google Cloud SQL (PostgreSQL)** managed via **Drizzle ORM** (`line_status_snapshots`, `disruption_events`, `disruption_cause_labels`, `ingestion_runs`, `eval_runs`, `users`). A scheduled 60-second server collector pulls live TfL Unified API (`api.tfl.gov.uk/Line/Mode/tube/Status?detail=true`) telemetry, detects status transitions (`started`/`changed`/`resolved`), and appends deduplicated rows, paired with SQL **hourly, daily, and weekly aggregate models**. Google Sheets / CSV remains strictly an export layer (`/api/export/sheets.csv?mode=snapshots|daily`).
- **Auth Guard**: Analyst warehouse write operations (`/api/db/sync`, `/api/db/causes/classify`, `/api/db/causes/verify`, `/api/db/evals/run`) verify Firebase Google Sign-In ID tokens via `src/middleware/auth.ts`.

### 2. Data-Quality & Freshness Monitoring (`src/services/tflDataQuality.ts`)
- Tracks newest snapshot age, last successful pull timestamp, poll failure count/rate, average latency (`ms`), per-line completeness %, and missing-minute gap events (`>2m` intervals), surfaced via a live header status badge and the **Data Health & Gaps** view.

### 3. SignalBox 45-Question Ground-Truth Evaluation Suite (`src/services/tflEvalSuite.ts`, `scripts/run_pipeline.ts`)
- Generates 45 deterministic ground-truth test cases across live status, exact-day %, weekly/monthly/quarterly rollups, hourly peaks, weekday comparisons, disruption counts/durations, station topology, and out-of-range guardrails, runs them end-to-end against SignalBox's tool-calling pipeline, and persists accuracy + per-miss diagnostics into `eval_runs` and `eval_results.json`.

### 4. Lead Analytical Insight Case Study (`src/services/tflAnalyticsModels.ts`)
- Computes peak daytime (`06:00–23:59`) disruption probability across `(line, weekday, hour)` slots, relative risk multiplier vs. network baseline, resolved incident duration metrics (`mean`, `median`, `P90`, and trend), and a full `7 × 24` weekday-by-hour disruption heatmap.

### 5. One-Time Gemini Disruption Cause Classification (`src/services/tflCauseClassifier.ts`)
- Normalizes and SHA-256 hashes each unique disruption reason text (`reason_hash`), invokes Gemini structured JSON classification **once per unseen unique reason** (never re-running on queries), attributes resolved incident durations back to active disruption causes, and supports authenticated human spot-check verification (`human_verified`).

### 6. Disruption Probability Forecast — Naive Baseline vs. GBDT (`src/services/tflForecastModel.ts`)
- Evaluates a **Naive Baseline** (Laplace-smoothed same `(line, weekday, hour)` prior rate) against a **Gradient-Boosted Decision Tree (GBDT)** binary logistic model on a strict chronological 70% train / 30% test split (reporting Brier Score, Log Loss, ROC-AUC, Accuracy @ 0.50, and split gain importance transparently).

### 7. Read-Only SQL Workbench & Dataset Schema Explorer (`src/components/TflSqlWorkbench.tsx`, `src/services/tflSqlWorkbench.ts`)
- **What & How**: Exposes a **SQL Workbench** tab inside **Data & ML** connected to Cloud SQL PostgreSQL via `GET /api/db/schema` and `POST /api/db/query`. Organizes all 14 warehouse tables, Drizzle-managed PostgreSQL SQL views, live telemetry, stations, ML forecast grid, and SignalBox eval cases under three datasets (`tfl_warehouse`, `tfl_analytics`, `tfl_live`), supports BigQuery-style backticks and `dataset.table` paths, enforces single-statement read-only `SELECT`/`WITH`/`EXPLAIN` queries inside `BEGIN READ ONLY` with an 8s timeout and 500-row cursor cap, and blocks mutations and user PII tables (`users`).

