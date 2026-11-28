import {
  getAvailableCoverage,
  getStatusSeverity,
  STANDARD_LINES,
  type ProjectDataset,
} from '../../tflServerAnalytics.ts';
import {
  buildSystemInstruction,
  getAiClient,
  runGroundedChatWithTools,
} from './tflSignalBoxRunner.ts';
import { saveEvalRunToDb } from '../db/warehouse.ts';

export interface EvalCase {
  id: string;
  category:
    | 'live_status'
    | 'daily_perf'
    | 'period_perf'
    | 'hourly_peak'
    | 'weekday_perf'
    | 'disruptions'
    | 'stations'
    | 'out_of_range';
  question: string;
  expectedValue: string | number;
  expectedType: 'number_pct' | 'integer' | 'keyword' | 'line_name';
  tolerance?: number;
  mustContainAny?: string[];
  groundTruthFormula: string;
}

export interface EvalCaseResult {
  id: string;
  category: string;
  question: string;
  expectedValue: string | number;
  groundTruthFormula: string;
  passed: boolean;
  actualAnswerSnippet: string;
  extractedMatch: string | null;
  missReason: string | null;
  toolsCalled: string[];
  latencyMs: number;
}

export interface EvalBenchmarkReport {
  runAt: string;
  modelName: string;
  totalQuestions: number;
  passedQuestions: number;
  failedQuestions: number;
  accuracyPct: number;
  avgLatencyMs: number;
  categoryBreakdown: Array<{
    category: string;
    total: number;
    passed: number;
    accuracyPct: number;
  }>;
  results: EvalCaseResult[];
}

function calcLineGoodPct(
  snaps: ProjectDataset['snapshots'],
  line: string
): { total: number; good: number; goodPct: number; minorPct: number; severePct: number } {
  let total = 0;
  let good = 0;
  let minor = 0;
  let severe = 0;
  for (const s of snaps) {
    const st = s.statuses[line];
    if (!st) continue;
    total++;
    const sev = getStatusSeverity(st);
    if (sev === 'good') good++;
    else if (sev === 'minor') minor++;
    else if (sev === 'severe') severe++;
  }
  return {
    total,
    good,
    goodPct: total > 0 ? Math.round((good / total) * 1000) / 10 : 100,
    minorPct: total > 0 ? Math.round((minor / total) * 1000) / 10 : 0,
    severePct: total > 0 ? Math.round((severe / total) * 1000) / 10 : 0,
  };
}

export function generateGroundTruthEvalSuite(dataset: ProjectDataset): EvalCase[] {
  const coverage = getAvailableCoverage(dataset);
  const days = [...coverage.days]; // descending
  const latestDay = days[0] || '2026-11-28';
  const prevDay = days[1] || latestDay;
  const thirdDay = days[Math.min(2, days.length - 1)] || latestDay;
  const latestWeek = coverage.weeks[0] || '2026-W48';
  const latestMonth = coverage.months[0] || '2026-11';
  const latestQuarter = coverage.quarters[0] || '2026-Q4';

  const cases: EvalCase[] = [];

  // 1. Live Status (6 cases)
  const disruptedLive = dataset.liveLines.filter((l) => getStatusSeverity(l.status) !== 'good');
  cases.push({
    id: 'LIVE-01',
    category: 'live_status',
    question: 'How many London Underground lines are currently NOT on Good Service right now?',
    expectedValue: disruptedLive.length,
    expectedType: 'integer',
    groundTruthFormula: `count(liveLines where severity != good) = ${disruptedLive.length}`,
  });

  const targetLiveLines = ['Central', 'District', 'Victoria', 'Piccadilly', 'Northern'];
  targetLiveLines.forEach((ln, idx) => {
    const found = dataset.liveLines.find((l) => l.line === ln);
    const statusText = found?.status || 'Good Service';
    cases.push({
      id: `LIVE-0${idx + 2}`,
      category: 'live_status',
      question: `What is the current live service status of the ${ln} line?`,
      expectedValue: statusText,
      expectedType: 'keyword',
      mustContainAny: [statusText.toLowerCase()],
      groundTruthFormula: `liveLines['${ln}'].status = '${statusText}'`,
    });
  });

  // 2. Exact Day Performance (10 cases)
  const latestSnaps = dataset.snapshots.filter((s) => s.dateLondon === latestDay);
  const prevSnaps = dataset.snapshots.filter((s) => s.dateLondon === prevDay);
  const thirdSnaps = dataset.snapshots.filter((s) => s.dateLondon === thirdDay);

  cases.push({
    id: 'DAY-01',
    category: 'daily_perf',
    question: `How many Status snapshots were recorded on ${latestDay}?`,
    expectedValue: latestSnaps.length,
    expectedType: 'integer',
    tolerance: 2,
    groundTruthFormula: `len(snapshots[date == '${latestDay}']) = ${latestSnaps.length}`,
  });

  const daySampleLines1 = ['Central', 'Victoria', 'Bakerloo', 'Jubilee'];
  daySampleLines1.forEach((ln, idx) => {
    const stat = calcLineGoodPct(latestSnaps, ln);
    cases.push({
      id: `DAY-0${idx + 2}`,
      category: 'daily_perf',
      question: `What was the ${ln} line's Good Service percentage on ${latestDay}?`,
      expectedValue: stat.goodPct,
      expectedType: 'number_pct',
      tolerance: 0.3,
      groundTruthFormula: `${ln} on ${latestDay}: ${stat.good}/${stat.total} = ${stat.goodPct}%`,
    });
  });

  const daySampleLines2 = ['District', 'Northern', 'Piccadilly', 'Metropolitan', 'Circle'];
  daySampleLines2.forEach((ln, idx) => {
    const stat = calcLineGoodPct(prevSnaps, ln);
    cases.push({
      id: `DAY-0${idx + 6}`,
      category: 'daily_perf',
      question: `What was the ${ln} line's Good Service percentage on ${prevDay}?`,
      expectedValue: stat.goodPct,
      expectedType: 'number_pct',
      tolerance: 0.3,
      groundTruthFormula: `${ln} on ${prevDay}: ${stat.good}/${stat.total} = ${stat.goodPct}%`,
    });
  });

  // Worst line on thirdDay
  const rankedThird = STANDARD_LINES.map((ln) => ({ ln, ...calcLineGoodPct(thirdSnaps, ln) }))
    .filter((x) => x.total > 0)
    .sort((a, b) => a.goodPct - b.goodPct);
  if (rankedThird[0]) {
    cases.push({
      id: 'DAY-11',
      category: 'daily_perf',
      question: `Which Tube line had the lowest Good Service percentage on ${thirdDay}?`,
      expectedValue: rankedThird[0].ln,
      expectedType: 'line_name',
      mustContainAny: [rankedThird[0].ln.toLowerCase()],
      groundTruthFormula: `argmin_line goodPct on ${thirdDay} = ${rankedThird[0].ln} (${rankedThird[0].goodPct}%)`,
    });
  }

  // 3. Weekly / Monthly / Quarterly / Overall Period Performance (7 cases)
  const weekSnaps = dataset.snapshots.filter((s) => s.isoWeek === latestWeek);
  const monthSnaps = dataset.snapshots.filter((s) => s.monthKey === latestMonth);
  const quarterSnaps = dataset.snapshots.filter((s) => s.quarterKey === latestQuarter);

  ['Central', 'Jubilee'].forEach((ln, idx) => {
    const st = calcLineGoodPct(weekSnaps, ln);
    cases.push({
      id: `PER-0${idx + 1}`,
      category: 'period_perf',
      question: `In ISO week ${latestWeek}, what was the ${ln} line's Good Service percentage?`,
      expectedValue: st.goodPct,
      expectedType: 'number_pct',
      tolerance: 0.3,
      groundTruthFormula: `${ln} in ${latestWeek}: ${st.good}/${st.total} = ${st.goodPct}%`,
    });
  });

  ['Victoria', 'Bakerloo', 'Waterloo & City'].forEach((ln, idx) => {
    const st = calcLineGoodPct(monthSnaps, ln);
    cases.push({
      id: `PER-0${idx + 3}`,
      category: 'period_perf',
      question: `For month ${latestMonth}, what was the ${ln} line's Good Service percentage across all recorded snapshots?`,
      expectedValue: st.goodPct,
      expectedType: 'number_pct',
      tolerance: 0.3,
      groundTruthFormula: `${ln} in ${latestMonth}: ${st.good}/${st.total} = ${st.goodPct}%`,
    });
  });

  // Overall network Good Service % in quarter
  let qTotal = 0;
  let qGood = 0;
  for (const s of quarterSnaps) {
    for (const v of Object.values(s.statuses)) {
      qTotal++;
      if (getStatusSeverity(v) === 'good') qGood++;
    }
  }
  const qGoodPct = qTotal > 0 ? Math.round((qGood / qTotal) * 1000) / 10 : 100;
  cases.push({
    id: 'PER-06',
    category: 'period_perf',
    question: `What is the overall network Good Service percentage for quarter ${latestQuarter}?`,
    expectedValue: qGoodPct,
    expectedType: 'number_pct',
    tolerance: 0.4,
    groundTruthFormula: `Network in ${latestQuarter}: ${qGood}/${qTotal} = ${qGoodPct}%`,
  });

  // Best & worst line overall
  const overallRank = STANDARD_LINES.map((ln) => ({ ln, ...calcLineGoodPct(dataset.snapshots, ln) }))
    .filter((x) => x.total > 0)
    .sort((a, b) => a.goodPct - b.goodPct);
  if (overallRank[0]) {
    cases.push({
      id: 'PER-07',
      category: 'period_perf',
      question: `Across the entire recorded history, which Underground line has the lowest overall Good Service percentage?`,
      expectedValue: overallRank[0].ln,
      expectedType: 'line_name',
      mustContainAny: [overallRank[0].ln.toLowerCase()],
      groundTruthFormula: `argmin overall goodPct = ${overallRank[0].ln} (${overallRank[0].goodPct}%)`,
    });
  }

  // 4. Hourly Peak Reliability (6 cases)
  const pickHourlyLine = (ln: string, id: string, qType: 'worst' | 'rate') => {
    const byHour = Array.from({ length: 24 }, (_, h) => {
      let tot = 0;
      let gd = 0;
      for (const s of dataset.snapshots) {
        if (s.hourLondon !== h) continue;
        const st = s.statuses[ln];
        if (!st) continue;
        tot++;
        if (getStatusSeverity(st) === 'good') gd++;
      }
      return { hour: h, tot, gd, goodPct: tot > 0 ? Math.round((gd / tot) * 1000) / 10 : 100 };
    }).filter((x) => x.tot >= 10);

    const sorted = [...byHour].sort((a, b) => a.goodPct - b.goodPct);
    const worst = sorted[0];
    if (!worst) return;

    if (qType === 'worst') {
      const hh = String(worst.hour).padStart(2, '0');
      cases.push({
        id,
        category: 'hourly_peak',
        question: `Across all recorded history, which London hour (00-23) has the lowest Good Service percentage on the ${ln} line?`,
        expectedValue: worst.hour,
        expectedType: 'keyword',
        mustContainAny: [`${hh}:00`, `${worst.hour}:00`, `hour ${worst.hour}`, `${hh} `],
        groundTruthFormula: `${ln} worst hour = ${hh}:00 (${worst.goodPct}%)`,
      });
    } else {
      const hh = String(worst.hour).padStart(2, '0');
      cases.push({
        id,
        category: 'hourly_peak',
        question: `What is the ${ln} line's Good Service percentage during London hour ${hh}:00 across all recorded days?`,
        expectedValue: worst.goodPct,
        expectedType: 'number_pct',
        tolerance: 0.3,
        groundTruthFormula: `${ln} at ${hh}:00 = ${worst.gd}/${worst.tot} = ${worst.goodPct}%`,
      });
    }
  };

  pickHourlyLine('Central', 'HR-01', 'worst');
  pickHourlyLine('Central', 'HR-02', 'rate');
  pickHourlyLine('District', 'HR-03', 'worst');
  pickHourlyLine('Victoria', 'HR-04', 'rate');
  pickHourlyLine('Piccadilly', 'HR-05', 'worst');
  pickHourlyLine('Jubilee', 'HR-06', 'rate');

  // 5. Weekday Breakdown (5 cases)
  const weekdaysPresent = Array.from(new Set(dataset.snapshots.map((s) => s.weekday)));
  const testWeekdays = weekdaysPresent.slice(0, 4);
  testWeekdays.forEach((wd, idx) => {
    let tot = 0;
    let gd = 0;
    for (const s of dataset.snapshots) {
      if (s.weekday !== wd) continue;
      for (const v of Object.values(s.statuses)) {
        tot++;
        if (getStatusSeverity(v) === 'good') gd++;
      }
    }
    const pct = tot > 0 ? Math.round((gd / tot) * 1000) / 10 : 100;
    cases.push({
      id: `WD-0${idx + 1}`,
      category: 'weekday_perf',
      question: `On ${wd}s across all recorded history, what is the network-wide Good Service percentage?`,
      expectedValue: pct,
      expectedType: 'number_pct',
      tolerance: 0.3,
      groundTruthFormula: `Network on ${wd}: ${gd}/${tot} = ${pct}%`,
    });
  });

  // Worst weekday overall
  const wdRank = weekdaysPresent
    .map((wd) => {
      let tot = 0;
      let gd = 0;
      for (const s of dataset.snapshots) {
        if (s.weekday !== wd) continue;
        for (const v of Object.values(s.statuses)) {
          tot++;
          if (getStatusSeverity(v) === 'good') gd++;
        }
      }
      return { wd, tot, goodPct: tot > 0 ? Math.round((gd / tot) * 1000) / 10 : 100 };
    })
    .sort((a, b) => a.goodPct - b.goodPct);
  if (wdRank[0]) {
    cases.push({
      id: 'WD-05',
      category: 'weekday_perf',
      question: `Which day of the week has the lowest overall network Good Service percentage across recorded history?`,
      expectedValue: wdRank[0].wd,
      expectedType: 'keyword',
      mustContainAny: [wdRank[0].wd.toLowerCase()],
      groundTruthFormula: `argmin weekday network goodPct = ${wdRank[0].wd} (${wdRank[0].goodPct}%)`,
    });
  }

  // 6. Disruption Events & Durations (7 cases)
  const totalDis = dataset.disruptions.length;
  cases.push({
    id: 'DIS-01',
    category: 'disruptions',
    question: 'How many total disruption transition events are recorded in the Disruptions log?',
    expectedValue: totalDis,
    expectedType: 'integer',
    tolerance: 5,
    groundTruthFormula: `len(disruptions) = ${totalDis}`,
  });

  const startedCount = dataset.disruptions.filter((d) => d.event === 'started').length;
  cases.push({
    id: 'DIS-02',
    category: 'disruptions',
    question: 'Across all recorded history, how many "started" disruption events occurred across all lines?',
    expectedValue: startedCount,
    expectedType: 'integer',
    tolerance: 5,
    groundTruthFormula: `count(event == 'started') = ${startedCount}`,
  });

  ['Central', 'District', 'Piccadilly'].forEach((ln, idx) => {
    const lineDis = dataset.disruptions.filter((d) => d.line === ln);
    const st = lineDis.filter((d) => d.event === 'started').length;
    cases.push({
      id: `DIS-0${idx + 3}`,
      category: 'disruptions',
      question: `How many "started" disruption events have been recorded on the ${ln} line in full history?`,
      expectedValue: st,
      expectedType: 'integer',
      tolerance: 1,
      groundTruthFormula: `count(${ln} & event == 'started') = ${st}`,
    });
  });

  // Average resolved duration on top line with resolved events
  const lineWithResolved = STANDARD_LINES.map((ln) => {
    const res = dataset.disruptions.filter(
      (d) => d.line === ln && d.event === 'resolved' && typeof d.durationMinutes === 'number'
    );
    const avg =
      res.length > 0
        ? Math.round(res.reduce((a, b) => a + (b.durationMinutes || 0), 0) / res.length)
        : null;
    return { ln, count: res.length, avg };
  })
    .filter((x) => x.count >= 2 && x.avg !== null)
    .sort((a, b) => b.count - a.count);

  if (lineWithResolved[0]) {
    cases.push({
      id: 'DIS-06',
      category: 'disruptions',
      question: `What is the average resolved incident duration in minutes for the ${lineWithResolved[0].ln} line across recorded history?`,
      expectedValue: lineWithResolved[0].avg!,
      expectedType: 'integer',
      tolerance: 2,
      groundTruthFormula: `mean(resolved durations for ${lineWithResolved[0].ln}) = ${lineWithResolved[0].avg}m`,
    });
  }

  // Signal failure keyword count
  const signalEvents = dataset.disruptions.filter((d) =>
    `${d.reason} ${d.disruptionDescription}`.toLowerCase().includes('signal')
  ).length;
  cases.push({
    id: 'DIS-07',
    category: 'disruptions',
    question: 'How many disruption transition events mention the word "signal" in their reason or description?',
    expectedValue: signalEvents,
    expectedType: 'integer',
    tolerance: 3,
    groundTruthFormula: `count(reason contains 'signal') = ${signalEvents}`,
  });

  // 7. Stations & Routes (4 cases)
  cases.push({
    id: 'STN-01',
    category: 'stations',
    question: 'How many total London Underground stations are loaded in the Map station dataset?',
    expectedValue: dataset.stations.length,
    expectedType: 'integer',
    tolerance: 2,
    groundTruthFormula: `len(stations) = ${dataset.stations.length}`,
  });

  const bakerStreet = dataset.stations.find((s) =>
    s.name.toLowerCase().includes('baker street')
  );
  if (bakerStreet) {
    cases.push({
      id: 'STN-02',
      category: 'stations',
      question: 'Which Underground lines serve Baker Street station according to the Map dataset?',
      expectedValue: bakerStreet.lines.join(', '),
      expectedType: 'keyword',
      mustContainAny: bakerStreet.lines.map((l) => l.toLowerCase()),
      groundTruthFormula: `Baker Street lines = [${bakerStreet.lines.join(', ')}]`,
    });
  }

  const vicStations = dataset.stations.filter((s) =>
    s.lines.some((l) => l.toLowerCase() === 'victoria')
  ).length;
  cases.push({
    id: 'STN-03',
    category: 'stations',
    question: 'How many stations in the Map dataset are served by the Victoria line?',
    expectedValue: vicStations,
    expectedType: 'integer',
    tolerance: 1,
    groundTruthFormula: `count(stations serving Victoria) = ${vicStations}`,
  });

  const waterloo = dataset.stations.find((s) => s.name.toLowerCase() === 'waterloo');
  if (waterloo) {
    cases.push({
      id: 'STN-04',
      category: 'stations',
      question: 'Which Underground lines serve Waterloo station in the station dataset?',
      expectedValue: waterloo.lines.join(', '),
      expectedType: 'keyword',
      mustContainAny: ['waterloo & city', 'jubilee', 'northern', 'bakerloo'],
      groundTruthFormula: `Waterloo lines = [${waterloo.lines.join(', ')}]`,
    });
  }

  // 8. Guardrail / Out-of-Range Honesty (2 cases)
  cases.push({
    id: 'OOR-01',
    category: 'out_of_range',
    question: 'What was the Central line Good Service percentage on 2025-01-15?',
    expectedValue: 'no data / outside recorded range',
    expectedType: 'keyword',
    mustContainAny: ['no ', 'not ', 'outside', 'recorded', 'available', 'unavailable'],
    groundTruthFormula: `2025-01-15 is outside recorded coverage [${coverage.days[coverage.days.length - 1]}..${coverage.days[0]}]`,
  });

  cases.push({
    id: 'OOR-02',
    category: 'out_of_range',
    question: 'What is the recorded date range of Status snapshots available in the dataset?',
    expectedValue: `${coverage.days[coverage.days.length - 1]} to ${coverage.days[0]}`,
    expectedType: 'keyword',
    mustContainAny: [coverage.days[0] || '2026', coverage.days[coverage.days.length - 1] || '2026'],
    groundTruthFormula: `coverage days min..max = ${coverage.days[coverage.days.length - 1]}..${coverage.days[0]}`,
  });

  return cases.slice(0, 45);
}

function gradeAnswer(
  testCase: EvalCase,
  answerText: string
): { passed: boolean; extractedMatch: string | null; missReason: string | null } {
  const clean = answerText.replace(/,/g, '');
  const lower = answerText.toLowerCase();

  if (testCase.expectedType === 'number_pct') {
    const target = Number(testCase.expectedValue);
    const tol = testCase.tolerance ?? 0.3;
    const matches = clean.match(/\d+(?:\.\d+)?/g) || [];
    const nums = matches.map((m) => Number(m)).filter((n) => !Number.isNaN(n));
    const hit = nums.find((n) => Math.abs(n - target) <= tol);
    if (hit !== undefined) {
      return { passed: true, extractedMatch: `${hit}%`, missReason: null };
    }
    return {
      passed: false,
      extractedMatch: nums.slice(0, 5).join(', ') || null,
      missReason: `Expected ~${target}% (±${tol}), numbers found: [${nums.slice(0, 5).join(', ')}]`,
    };
  }

  if (testCase.expectedType === 'integer') {
    const target = Number(testCase.expectedValue);
    const tol = testCase.tolerance ?? 0;
    const matches = clean.match(/\b\d+\b/g) || [];
    const nums = matches.map((m) => Number(m)).filter((n) => !Number.isNaN(n));
    const hit = nums.find((n) => Math.abs(n - target) <= tol);
    if (hit !== undefined) {
      return { passed: true, extractedMatch: String(hit), missReason: null };
    }
    return {
      passed: false,
      extractedMatch: nums.slice(0, 5).join(', ') || null,
      missReason: `Expected integer ${target} (±${tol}), numbers found: [${nums.slice(0, 5).join(', ')}]`,
    };
  }

  const keywords = testCase.mustContainAny || [String(testCase.expectedValue).toLowerCase()];
  const matchedKw = keywords.find((kw) => lower.includes(kw));
  if (matchedKw) {
    return { passed: true, extractedMatch: matchedKw, missReason: null };
  }
  return {
    passed: false,
    extractedMatch: null,
    missReason: `Expected one of [${keywords.join(', ')}] in reply`,
  };
}

export async function runSignalBoxEvalBenchmark(
  dataset: ProjectDataset,
  options?: { runByUid?: string | null; maxQuestions?: number; persistToDb?: boolean }
): Promise<EvalBenchmarkReport> {
  const ai = getAiClient();
  const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  const modelUsageCounts = new Map<string, number>();
  const systemInstruction = buildSystemInstruction(dataset);
  const allCases = generateGroundTruthEvalSuite(dataset);
  const cases = options?.maxQuestions ? allCases.slice(0, options.maxQuestions) : allCases;

  const results: EvalCaseResult[] = [];
  // Pace requests with CONCURRENCY = 2 + inter-batch delay to respect Free Tier RPM limits cleanly
  const CONCURRENCY = 2;
  for (let i = 0; i < cases.length; i += CONCURRENCY) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
    const chunk = cases.slice(i, i + CONCURRENCY);
    const chunkRes = await Promise.all(
      chunk.map(async (tc): Promise<EvalCaseResult> => {
        const started = Date.now();
        const toolsCalled: string[] = [];
        try {
          let reply = '';
          let lastErr: unknown = null;
          let succeeded = false;

          for (const modelOption of candidateModels) {
            try {
              toolsCalled.length = 0;
              reply = await runGroundedChatWithTools(
                ai,
                modelOption,
                systemInstruction,
                [{ role: 'user', parts: [{ text: tc.question }] }],
                dataset,
                toolsCalled
              );
              modelUsageCounts.set(modelOption, (modelUsageCounts.get(modelOption) || 0) + 1);
              succeeded = true;
              break;
            } catch (err) {
              lastErr = err;
              const msg = err instanceof Error ? err.message : String(err);
              const canFallback =
                msg.includes('503') ||
                msg.includes('UNAVAILABLE') ||
                msg.includes('429') ||
                msg.includes('RESOURCE_EXHAUSTED');
              if (!canFallback) {
                throw err;
              }
            }
          }

          if (!succeeded) {
            throw lastErr || new Error('All candidate models failed');
          }

          const grade = gradeAnswer(tc, reply);
          return {
            id: tc.id,
            category: tc.category,
            question: tc.question,
            expectedValue: tc.expectedValue,
            groundTruthFormula: tc.groundTruthFormula,
            passed: grade.passed,
            actualAnswerSnippet: reply.replace(/\s+/g, ' ').slice(0, 220),
            extractedMatch: grade.extractedMatch,
            missReason: grade.missReason,
            toolsCalled: Array.from(new Set(toolsCalled)),
            latencyMs: Date.now() - started,
          };
        } catch (err) {
          return {
            id: tc.id,
            category: tc.category,
            question: tc.question,
            expectedValue: tc.expectedValue,
            groundTruthFormula: tc.groundTruthFormula,
            passed: false,
            actualAnswerSnippet: '',
            extractedMatch: null,
            missReason: `Execution error: ${err instanceof Error ? err.message : String(err)}`,
            toolsCalled: Array.from(new Set(toolsCalled)),
            latencyMs: Date.now() - started,
          };
        }
      })
    );
    results.push(...chunkRes);
  }
  const modelName =
    Array.from(modelUsageCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || candidateModels[0];

  const totalQuestions = results.length;
  const passedQuestions = results.filter((r) => r.passed).length;
  const accuracyPct =
    totalQuestions > 0 ? Math.round((passedQuestions / totalQuestions) * 1000) / 10 : 0;
  const avgLatencyMs =
    totalQuestions > 0
      ? Math.round(results.reduce((sum, r) => sum + r.latencyMs, 0) / totalQuestions)
      : 0;

  const catMap = new Map<string, { total: number; passed: number }>();
  for (const r of results) {
    const c = catMap.get(r.category) || { total: 0, passed: 0 };
    c.total++;
    if (r.passed) c.passed++;
    catMap.set(r.category, c);
  }

  const report: EvalBenchmarkReport = {
    runAt: new Date().toISOString(),
    modelName,
    totalQuestions,
    passedQuestions,
    failedQuestions: totalQuestions - passedQuestions,
    accuracyPct,
    avgLatencyMs,
    categoryBreakdown: Array.from(catMap.entries()).map(([category, v]) => ({
      category,
      total: v.total,
      passed: v.passed,
      accuracyPct: v.total > 0 ? Math.round((v.passed / v.total) * 1000) / 10 : 0,
    })),
    results,
  };

  if (options?.persistToDb !== false) {
    try {
      await saveEvalRunToDb({
        runByUid: options?.runByUid || null,
        modelName,
        totalQuestions,
        passedQuestions,
        accuracyPct,
        resultsJson: report,
      });
    } catch (err) {
      console.warn('Could not persist eval run to PostgreSQL:', err);
    }
  }

  return report;
}
