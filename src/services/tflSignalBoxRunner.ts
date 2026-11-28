import { GoogleGenAI } from '@google/genai';
import type { Content } from '@google/genai';
import {
  executeProjectTool,
  getAvailableCoverage,
  getStatusSeverity,
  LINE_META,
  PROJECT_TOOL_DECLARATIONS,
  type ProjectDataset,
} from '../../tflServerAnalytics.ts';

export function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is missing. Please configure GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function buildSystemInstruction(dataset: ProjectDataset): string {
  const londonTime = new Date().toLocaleString('en-GB', {
    timeZone: 'Europe/London',
    dateStyle: 'full',
    timeStyle: 'medium',
  });

  const coverage = getAvailableCoverage(dataset);

  const liveLinesBlock =
    dataset.liveLines.length > 0
      ? dataset.liveLines
          .map((l) => {
            const route = LINE_META[l.line]?.terminalRoute
              ? ` (${LINE_META[l.line].terminalRoute})`
              : '';
            const reasonText = l.reason ? ` | Reason: ${l.reason}` : '';
            const closureText = l.closureText ? ` | Closure: ${l.closureText}` : '';
            return `- ${l.line}${route}: ${l.status}${reasonText}${closureText}`;
          })
          .join('\n')
      : 'No live line status records are currently available.';

  const recentDisruptionsBlock =
    dataset.disruptions.length > 0
      ? dataset.disruptions
          .slice(-15)
          .map(
            (d) =>
              `- ${d.dateLondon} ${d.timeLondon} | ${d.line} [${d.event.toUpperCase()}] -> ${d.status}${
                d.durationMinutes ? ` (lasted ${d.durationMinutes}m)` : ''
              }${d.reason ? ` | ${d.reason}` : ''}`
          )
          .join('\n')
      : 'No disruption transitions logged yet.';

  const affectedStationsCount = dataset.stations.filter(
    (s) => getStatusSeverity(s.status) !== 'good'
  ).length;

  return `You are SignalBox, the Transport for London (TfL) Live & Historical Train Data Assistant inside the "Transport for London" web app.
Your top priority is 100% FACTUAL AND MATHEMATICAL ACCURACY grounded strictly in the project's full dataset (Live Status, Map Stations, Status Sheet History, Disruptions Sheet Transition Log, and PostgreSQL warehouse aggregates).

Current London Time: ${londonTime}
Live Telemetry Snapshot Timestamp: ${dataset.dataTimestamp}
User Current App Tab: ${dataset.activeTab || 'unknown'}

=== DATASET COVERAGE AVAILABLE VIA YOUR TOOLS ===
- Status Sheet Snapshots: ${coverage.snapshotCount} minute-by-minute network snapshots
- Disruptions Sheet Transitions: ${coverage.disruptionCount} started/changed/resolved events
- Map Stations Loaded: ${coverage.stationCount} stations (${affectedStationsCount} currently affected)
- Recorded London Dates: ${coverage.days.join(', ') || 'None'}
- Recorded ISO Weeks: ${coverage.weeks.join(', ') || 'None'}
- Recorded Months: ${coverage.months.join(', ') || 'None'}
- Recorded Quarters: ${coverage.quarters.join(', ') || 'None'}
- Recorded Years: ${coverage.years.join(', ') || 'None'}

=== LIVE LONDON UNDERGROUND LINE STATUS ===
${liveLinesBlock}

=== LATEST 15 DISRUPTION TRANSITIONS (DISRUPTIONS SHEET) ===
${recentDisruptionsBlock}

=== CRITICAL TOOL-USE & ACCURACY RULES ===
1. You have full access to the entire project dataset through 5 server-side query tools:
   - \`get_live_line_status\`: Live line statuses, routes, reasons, closures.
   - \`query_performance_analytics\`: Exact Good Service %, Minor/Severe %, snapshot counts, started/changed/resolved counts, avg incident durations, hourly breakdowns (\`hour_london\`), weekday breakdowns (\`weekday\`), and daily/monthly trends for ANY timeframe (\`day\`, \`week\`, \`month\`, \`quarter\`, \`year\`, \`custom\`, \`all\`) and ANY line.
   - \`query_disruption_events\`: Search/filter ALL ${coverage.disruptionCount} historical disruption transitions by line, event type (\`started\`/\`changed\`/\`resolved\`), date, date range, keyword, or snapshot ID.
   - \`lookup_status_snapshots\`: Look up exact minute-by-minute Status sheet snapshots by date, hour, time range, line, non-good status, or snapshot ID.
   - \`query_stations_and_routes\`: Search ALL ${coverage.stationCount} stations by name, served line, or status (\`good\`/\`disrupted\`/\`all\`) with coordinates, lines, and reasons.
2. NEVER guess, estimate, or compute percentages or event timestamps in your head when a user asks about performance, comparisons, exact times, specific dates/weeks/months/quarters/years, historical disruptions, or station/line details — ALWAYS call the appropriate tool(s) first so your numbers match the Status & Disruptions pages down to the exact snapshot and percentage!
3. When quoting Good Service %, snapshot counts, or event counts, state the exact numbers returned by the tool clearly (e.g., "94.2%", "1,234 snapshots").
4. If the user asks about a date, week, month, quarter, or year outside the recorded coverage above, call the analytics tool to verify and clearly state the exact recorded date range available rather than inventing data.
5. Format answers cleanly with scannable headings or bullet points suited to both mobile and desktop screens.`;
}

function isRetryableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT')
  );
}

function parseRetryDelayMs(err: unknown): number | null {
  const msg = err instanceof Error ? err.message : String(err);
  const match = msg.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (match) {
    return Math.ceil(Number(match[1]) * 1000) + 750;
  }
  return null;
}

async function generateWithRetry<T>(fn: () => Promise<T>, maxAttempts = 4): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts || !isRetryableError(err)) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      const explicitDelay = parseRetryDelayMs(err);
      const is429 = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
      const delayMs =
        explicitDelay ??
        (is429
          ? 12000 * attempt + Math.floor(Math.random() * 1000)
          : 1000 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 400));
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

export async function runGroundedChatWithTools(
  ai: GoogleGenAI,
  model: string,
  systemInstruction: string,
  baseContents: Content[],
  dataset: ProjectDataset,
  toolsCalledOut?: string[]
): Promise<string> {
  const contents: Content[] = [...baseContents];
  const MAX_TOOL_ROUNDS = 6;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await generateWithRetry(
      () =>
        ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            tools: [{ functionDeclarations: PROJECT_TOOL_DECLARATIONS }],
          },
        }),
      3
    );

    const functionCalls = response.functionCalls;
    const candidateContent = response.candidates?.[0]?.content;

    if (!functionCalls || functionCalls.length === 0) {
      const text = (response.text ?? '').trim();
      if (text) return text;
      throw new Error('The assistant returned an empty response. Please try again.');
    }

    if (candidateContent) {
      contents.push(candidateContent);
    }

    const toolResponseParts = functionCalls.map((fc) => {
      const toolName = fc.name || '';
      if (toolsCalledOut && toolName) toolsCalledOut.push(toolName);
      const result = executeProjectTool(
        toolName,
        (fc.args as Record<string, unknown> | undefined) || {},
        dataset
      );
      return {
        functionResponse: {
          id: fc.id,
          name: toolName,
          response: { result },
        },
      };
    });

    contents.push({
      role: 'user',
      parts: toolResponseParts,
    });
  }

  throw new Error('The assistant reached the maximum data lookup steps for this query.');
}
