import { GoogleGenAI, Type } from '@google/genai';
import type { ServerDisruptionItem, ServerLineStatusItem } from '../../tflServerAnalytics.ts';
import {
  getAllCauseLabelsFromDb,
  hashReasonText,
  upsertCauseLabelsToDb,
} from '../db/warehouse.ts';

export const CAUSE_CATEGORIES = [
  'Signal Failure',
  'Train Cancellations / Fleet',
  'Staff Shortage',
  'Passenger Incident',
  'Track / Infrastructure Work',
  'Weather',
  'Planned Closure',
  'Other',
] as const;

export type DisruptionCauseCategory = (typeof CAUSE_CATEGORIES)[number];

export interface CauseLabelRecord {
  reasonHash: string;
  reasonText: string;
  category: string;
  rationale: string;
  modelName: string;
  humanVerified: boolean;
  verifiedByUid: string | null;
  verifiedNote: string | null;
  occurrences: number;
  lines: string[];
  avgDurationMinutes: number | null;
}

export interface CauseSummaryBucket {
  category: string;
  eventCount: number;
  uniqueReasonsCount: number;
  sharePct: number;
  avgDurationMinutes: number | null;
}

export interface CauseAnalyticsReport {
  totalDisruptionEventsWithReason: number;
  totalUniqueReasons: number;
  classifiedUniqueReasons: number;
  pendingUniqueReasons: number;
  verifiedSampleCount: number;
  categories: CauseSummaryBucket[];
  labels: CauseLabelRecord[];
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeReason(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function extractUniqueReasons(
  disruptions: ServerDisruptionItem[],
  liveLines: ServerLineStatusItem[] = []
) {
  const map = new Map<
    string,
    {
      reasonHash: string;
      reasonText: string;
      occurrences: number;
      lines: Set<string>;
      durations: number[];
    }
  >();

  const ordered = [...disruptions].sort((a, b) => a.timestampMs - b.timestampMs);
  const activeReasonHashByLine = new Map<string, string>();

  for (const d of ordered) {
    const raw = normalizeReason(d.reason || d.closureText || d.disruptionDescription || '');
    if (raw) {
      const h = hashReasonText(raw);
      let entry = map.get(h);
      if (!entry) {
        entry = {
          reasonHash: h,
          reasonText: raw,
          occurrences: 0,
          lines: new Set(),
          durations: [],
        };
        map.set(h, entry);
      }
      entry.occurrences++;
      entry.lines.add(d.line);
      if (d.event === 'started' || d.event === 'changed') {
        activeReasonHashByLine.set(d.line, h);
      }
    }

    if (d.event === 'resolved' && typeof d.durationMinutes === 'number' && d.durationMinutes > 0) {
      const prevHash = activeReasonHashByLine.get(d.line);
      if (prevHash) {
        const entry = map.get(prevHash);
        if (entry) entry.durations.push(d.durationMinutes);
        activeReasonHashByLine.delete(d.line);
      }
    }
  }

  for (const l of liveLines) {
    const raw = normalizeReason(l.reason || l.closureText || '');
    if (!raw) continue;
    const h = hashReasonText(raw);
    if (!map.has(h)) {
      map.set(h, {
        reasonHash: h,
        reasonText: raw,
        occurrences: 1,
        lines: new Set([l.line]),
        durations: [],
      });
    }
  }

  return map;
}

function deterministicFallbackCategory(reasonText: string): {
  category: DisruptionCauseCategory;
  rationale: string;
} {
  const t = reasonText.toLowerCase();
  if (t.includes('signal') || t.includes('points failure') || t.includes('track circuit')) {
    return { category: 'Signal Failure', rationale: 'Matches signalling/points failure keyword.' };
  }
  if (
    t.includes('train cancellation') ||
    t.includes('shortage of trains') ||
    t.includes('defective train') ||
    t.includes('faulty train') ||
    t.includes('fleet')
  ) {
    return {
      category: 'Train Cancellations / Fleet',
      rationale: 'Matches fleet/rolling stock or train cancellation notice.',
    };
  }
  if (t.includes('staff') || t.includes('driver') || t.includes('absence') || t.includes('sickness')) {
    return { category: 'Staff Shortage', rationale: 'Matches operational staff/crew availability.' };
  }
  if (
    t.includes('passenger') ||
    t.includes('customer') ||
    t.includes('ill') ||
    t.includes('emergency') ||
    t.includes('trespass') ||
    t.includes('security') ||
    t.includes('casualty')
  ) {
    return {
      category: 'Passenger Incident',
      rationale: 'Matches passenger/customer or track trespass incident.',
    };
  }
  if (
    t.includes('planned') ||
    t.includes('engineering') ||
    t.includes('weekend') ||
    t.includes('sunday') ||
    t.includes('no service')
  ) {
    return { category: 'Planned Closure', rationale: 'Matches planned engineering or scheduled closure.' };
  }
  if (
    t.includes('track') ||
    t.includes('power') ||
    t.includes('infrastructure') ||
    t.includes('overrunning') ||
    t.includes('repair')
  ) {
    return {
      category: 'Track / Infrastructure Work',
      rationale: 'Matches track/power/infrastructure fault or repair.',
    };
  }
  if (
    t.includes('weather') ||
    t.includes('rain') ||
    t.includes('flood') ||
    t.includes('wind') ||
    t.includes('leaf') ||
    t.includes('ice') ||
    t.includes('snow')
  ) {
    return { category: 'Weather', rationale: 'Matches weather/adverse railhead conditions.' };
  }
  return { category: 'Other', rationale: 'Uncategorized operational disruption notice.' };
}

async function generateCausesWithFallback(
  ai: GoogleGenAI,
  promptText: string
): Promise<{ text: string; modelUsed: string }> {
  const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastErr: unknown;
  for (const modelName of models) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        config: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                reasonHash: { type: Type.STRING },
                category: { type: Type.STRING },
                rationale: { type: Type.STRING },
              },
              required: ['reasonHash', 'category', 'rationale'],
            },
          },
        },
      });
      return { text: response.text || '[]', modelUsed: modelName };
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function classifyNewReasonsWithGemini(
  disruptions: ServerDisruptionItem[],
  liveLines: ServerLineStatusItem[] = [],
  maxNewToClassify: number = 100
): Promise<{ newlyClassified: number; modelUsed: string }> {
  const uniqueMap = extractUniqueReasons(disruptions, liveLines);
  const existingRows = await getAllCauseLabelsFromDb();
  const existingHashes = new Set(existingRows.map((r) => r.reasonHash));

  const missing = Array.from(uniqueMap.values()).filter((u) => !existingHashes.has(u.reasonHash));
  if (missing.length === 0) {
    return { newlyClassified: 0, modelUsed: 'cached' };
  }

  const targetSlice = missing.slice(0, maxNewToClassify);
  const ai = getAiClient();
  let lastModelUsed = 'rule-fallback';
  let totalInserted = 0;

  // Process in clean batches of 40 so Gemini JSON output stays compact and reliable
  for (let i = 0; i < targetSlice.length; i += 40) {
    const batch = targetSlice.slice(i, i + 40);
    let classifiedItems: Array<{
      reasonHash: string;
      reasonText: string;
      category: string;
      rationale: string;
      modelName: string;
    }> = [];

    if (ai) {
      try {
        const promptItems = batch.map((b) => ({
          reasonHash: b.reasonHash,
          reasonText: b.reasonText,
        }));

        const promptText = `Classify each unique London Underground disruption reason into EXACTLY ONE category from this allowed list:
${CAUSE_CATEGORIES.map((c) => `- ${c}`).join('\n')}

Rules:
- Map signal/points/track-circuit faults to "Signal Failure".
- Map train cancellations, defective/faulty trains, or rolling stock availability to "Train Cancellations / Fleet".
- Map crew/driver/station staff shortages to "Staff Shortage".
- Map ill passengers, customer incidents, trespassers, emergency services, or security alerts to "Passenger Incident".
- Map track faults, power supply issues, broken rails, or overrunning engineering work to "Track / Infrastructure Work".
- Map flooding, high winds, snow, ice, or leaf fall to "Weather".
- Map scheduled weekend/planned engineering closures to "Planned Closure".
- Otherwise use "Other".
- Keep rationale concise (max 12 words).

Items to classify:
${JSON.stringify(promptItems)}`;

        const res = await generateCausesWithFallback(ai, promptText);
        lastModelUsed = res.modelUsed;
        const parsed = JSON.parse(res.text) as Array<{
          reasonHash: string;
          category: string;
          rationale: string;
        }>;
        const parsedByHash = new Map(parsed.map((p) => [p.reasonHash, p]));

        classifiedItems = batch.map((b) => {
          const hit = parsedByHash.get(b.reasonHash);
          const validCat = CAUSE_CATEGORIES.includes(hit?.category as DisruptionCauseCategory)
            ? hit!.category
            : deterministicFallbackCategory(b.reasonText).category;
          return {
            reasonHash: b.reasonHash,
            reasonText: b.reasonText,
            category: validCat,
            rationale: (hit?.rationale || 'Classified via Gemini pipeline').slice(0, 140),
            modelName: res.modelUsed,
          };
        });
      } catch (err) {
        console.warn('Gemini classification batch warning, using deterministic fallback:', err);
        classifiedItems = batch.map((b) => {
          const fb = deterministicFallbackCategory(b.reasonText);
          return {
            reasonHash: b.reasonHash,
            reasonText: b.reasonText,
            category: fb.category,
            rationale: fb.rationale,
            modelName: 'rule-fallback',
          };
        });
      }
    } else {
      classifiedItems = batch.map((b) => {
        const fb = deterministicFallbackCategory(b.reasonText);
        return {
          reasonHash: b.reasonHash,
          reasonText: b.reasonText,
          category: fb.category,
          rationale: fb.rationale,
          modelName: 'rule-fallback',
        };
      });
    }

    await upsertCauseLabelsToDb(classifiedItems);
    totalInserted += classifiedItems.length;
  }

  return { newlyClassified: totalInserted, modelUsed: lastModelUsed };
}

export async function buildCauseAnalyticsReport(
  disruptions: ServerDisruptionItem[],
  liveLines: ServerLineStatusItem[] = []
): Promise<CauseAnalyticsReport> {
  const uniqueMap = extractUniqueReasons(disruptions, liveLines);
  let dbLabels: Awaited<ReturnType<typeof getAllCauseLabelsFromDb>> = [];
  try {
    dbLabels = await getAllCauseLabelsFromDb();
  } catch {
    dbLabels = [];
  }
  const dbMap = new Map(dbLabels.map((l) => [l.reasonHash, l]));

  const labels: CauseLabelRecord[] = [];
  const catStats = new Map<
    string,
    { eventCount: number; uniqueHashes: Set<string>; durations: number[] }
  >();

  let classifiedCount = 0;
  let pendingCount = 0;
  let verifiedCount = 0;
  let totalWithReason = 0;

  for (const u of uniqueMap.values()) {
    totalWithReason += u.occurrences;
    const saved = dbMap.get(u.reasonHash);
    if (saved) classifiedCount++;
    else pendingCount++;
    if (saved?.humanVerified) verifiedCount++;

    const category = saved?.category || deterministicFallbackCategory(u.reasonText).category;
    const avgDur =
      u.durations.length > 0
        ? Math.round(u.durations.reduce((a, b) => a + b, 0) / u.durations.length)
        : null;

    labels.push({
      reasonHash: u.reasonHash,
      reasonText: u.reasonText,
      category,
      rationale: saved?.rationale || 'Pending one-time Gemini classification',
      modelName: saved?.modelName || 'unclassified-preview',
      humanVerified: Boolean(saved?.humanVerified),
      verifiedByUid: saved?.verifiedByUid || null,
      verifiedNote: saved?.verifiedNote || null,
      occurrences: u.occurrences,
      lines: Array.from(u.lines).sort(),
      avgDurationMinutes: avgDur,
    });

    let bucket = catStats.get(category);
    if (!bucket) {
      bucket = { eventCount: 0, uniqueHashes: new Set(), durations: [] };
      catStats.set(category, bucket);
    }
    bucket.eventCount += u.occurrences;
    bucket.uniqueHashes.add(u.reasonHash);
    bucket.durations.push(...u.durations);
  }

  labels.sort((a, b) => b.occurrences - a.occurrences);

  const categories: CauseSummaryBucket[] = Array.from(catStats.entries())
    .map(([category, st]) => ({
      category,
      eventCount: st.eventCount,
      uniqueReasonsCount: st.uniqueHashes.size,
      sharePct: totalWithReason > 0 ? Math.round((st.eventCount / totalWithReason) * 1000) / 10 : 0,
      avgDurationMinutes:
        st.durations.length > 0
          ? Math.round(st.durations.reduce((a, b) => a + b, 0) / st.durations.length)
          : null,
    }))
    .sort((a, b) => b.eventCount - a.eventCount);

  return {
    totalDisruptionEventsWithReason: totalWithReason,
    totalUniqueReasons: uniqueMap.size,
    classifiedUniqueReasons: classifiedCount,
    pendingUniqueReasons: pendingCount,
    verifiedSampleCount: verifiedCount,
    categories,
    labels,
  };
}
