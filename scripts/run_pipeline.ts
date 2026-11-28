import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import {
  normalizeDisruptionRows,
  normalizeLiveLineItems,
  normalizeStatusRows,
  type ProjectDataset,
} from '../tflServerAnalytics.ts';
import { deriveStationsFromLines } from '../src/data/tflStations.ts';
import { tflCollector } from '../src/services/tflCollector.ts';
import { classifyNewReasonsWithGemini, buildCauseAnalyticsReport } from '../src/services/tflCauseClassifier.ts';
import { computeLeadInsightReport } from '../src/services/tflAnalyticsModels.ts';
import { buildForecastReport } from '../src/services/tflForecastModel.ts';
import { runSignalBoxEvalBenchmark } from '../src/services/tflEvalSuite.ts';

const BASE =
  'https://script.google.com/macros/s/AKfycbwJsdPXbMRdK-dihdzvGKDIbJQ4CSQok-ocsv9MqSL5qnc6Qm-GCu_bo2MpMpl7eUJZ/exec';

async function loadDataset(): Promise<ProjectDataset> {
  const [liveRes, statusRes, disRes] = await Promise.all([
    fetch(BASE),
    fetch(`${BASE}?status=3650`),
    fetch(`${BASE}?disruptions=3650`),
  ]);

  const rawLive = (await liveRes.json()) as unknown[];
  const rawStatus = (await statusRes.json()) as unknown[];
  const rawDis = (await disRes.json()) as unknown[];

  const liveLines = normalizeLiveLineItems(rawLive);
  const snapshots = normalizeStatusRows(rawStatus);
  const disruptions = normalizeDisruptionRows(rawDis);
  const stations = deriveStationsFromLines(
    liveLines.map((l) => ({
      line: l.line,
      status: l.status,
      severity: l.severity,
      reason: l.reason,
      updated: l.updated,
    }))
  ).map((s) => ({
    name: s.name,
    lat: s.lat,
    lon: s.lon,
    lines: s.lines.map((l) => l),
    status: s.status,
    severity: s.severity,
    reason: s.reason,
  }));

  return {
    liveLines,
    stations,
    snapshots,
    disruptions,
    dataTimestamp: liveLines[0]?.updated || new Date().toISOString(),
  };
}

async function main() {
  const mode = process.argv[2] || 'all';
  console.log('Loading TfL live + historical dataset...');
  const dataset = await loadDataset();
  console.log(
    `Loaded ${dataset.snapshots.length} snapshots, ${dataset.disruptions.length} disruption events, ${dataset.stations.length} stations.`
  );

  if (mode === 'all' || mode === 'ingest') {
    console.log('Running Cloud SQL archive backfill & live TfL poll...');
    const bf = await tflCollector.backfillHistoricalArchiveToPostgres(false);
    const live = await tflCollector.pollLiveTflToPostgres();
    console.log('Backfill:', bf, 'Live poll:', { written: live.written });
  }

  if (mode === 'all' || mode === 'causes') {
    console.log('Running one-time Gemini disruption cause classification...');
    const cls = await classifyNewReasonsWithGemini(dataset.disruptions, dataset.liveLines, 500);
    const report = await buildCauseAnalyticsReport(dataset.disruptions, dataset.liveLines);
    console.log('Classification result:', cls);
    console.log('Category breakdown:', report.categories);
  }

  if (mode === 'all' || mode === 'insights') {
    const insight = computeLeadInsightReport(dataset.snapshots, dataset.disruptions);
    console.log('\n=== LEAD INSIGHT ===');
    console.log(insight.headline);
    console.log(insight.summary);
    console.log('Top 5 slots:', insight.topSlots.slice(0, 5));
    console.log('Duration finding:', {
      resolvedCount: insight.durationFinding.resolvedCount,
      mean: insight.durationFinding.meanMinutes,
      median: insight.durationFinding.medianMinutes,
      p90: insight.durationFinding.p90Minutes,
      trend: insight.durationFinding.trendDirection,
    });

    const forecast = buildForecastReport(dataset.snapshots);
    console.log('\n=== FORECAST COMPARISON ===');
    console.log('Train:', forecast.trainedOnCount, forecast.trainDateRange);
    console.log('Test:', forecast.testedOnCount, forecast.testDateRange);
    console.log('Naive:', forecast.naiveBaseline);
    console.log('GBDT:', forecast.gbdtModel);
    console.log('Comparison:', forecast.comparison);
    console.log('Feature importance:', forecast.featureImportance);
  }

  if (mode === 'all' || mode === 'evals') {
    console.log('\nRunning SignalBox 45-question ground-truth benchmark...');
    const evalReport = await runSignalBoxEvalBenchmark(dataset, {
      maxQuestions: 45,
      persistToDb: true,
    });
    fs.writeFileSync(path.join(process.cwd(), 'eval_results.json'), JSON.stringify(evalReport, null, 2));
    console.log(
      `\nSignalBox Benchmark: ${evalReport.passedQuestions}/${evalReport.totalQuestions} (${evalReport.accuracyPct}%), avg latency ${evalReport.avgLatencyMs}ms`
    );
    const misses = evalReport.results.filter((r) => !r.passed);
    if (misses.length > 0) {
      console.log('Misses:');
      for (const m of misses) {
        console.log(`- [${m.id}] ${m.question} -> ${m.missReason}`);
      }
    }
  }

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
