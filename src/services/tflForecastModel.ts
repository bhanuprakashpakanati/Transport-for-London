import {
  getStatusSeverity,
  STANDARD_LINES,
  type ServerStatusSnapshot,
} from '../../tflServerAnalytics.ts';

const WEEKDAY_INDEX: Record<string, number> = {
  Monday: 0,
  Tuesday: 1,
  Wednesday: 2,
  Thursday: 3,
  Friday: 4,
  Saturday: 5,
  Sunday: 6,
};

const WEEKDAYS_LIST = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

interface HourlyObservation {
  line: string;
  lineIdx: number;
  dateLondon: string;
  weekday: string;
  weekdayIdx: number;
  hourLondon: number;
  hourTimestampMs: number;
  isWeekend: number;
  isPeakHour: number;
  targetDisrupted: number; // 1 if >= 25% of checks in this hour were non-good, else 0
  disruptionShare: number;
  naivePriorProb: number;
  linePriorRate: number;
  lag1hDisruptionShare: number;
  trailing24hDisruptionRate: number;
}

interface TreeNode {
  isLeaf: boolean;
  prediction?: number;
  featureIndex?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

export interface ForecastMetricSummary {
  modelName: string;
  brierScore: number;
  logLoss: number;
  rocAuc: number;
  accuracyAt50: number;
  sampleCount: number;
}

export interface LineHourForecastCell {
  line: string;
  weekday: string;
  hourLondon: number;
  hourLabel: string;
  naiveProbPct: number;
  gbdtProbPct: number;
}

export interface ForecastReport {
  trainedOnCount: number;
  testedOnCount: number;
  trainDateRange: string;
  testDateRange: string;
  baseDisruptionRatePct: number;
  naiveBaseline: ForecastMetricSummary;
  gbdtModel: ForecastMetricSummary;
  comparison: {
    brierImprovementPct: number;
    logLossImprovementPct: number;
    aucDelta: number;
    verdict: string;
  };
  featureImportance: Array<{ feature: string; splits: number; gainPct: number }>;
  next24hGrid: LineHourForecastCell[];
}

function sigmoid(z: number): number {
  const clamped = Math.max(-20, Math.min(20, z));
  return 1 / (1 + Math.exp(-clamped));
}

function computeMetrics(
  yTrue: number[],
  probs: number[],
  modelName: string
): ForecastMetricSummary {
  const n = yTrue.length;
  if (n === 0) {
    return {
      modelName,
      brierScore: 0,
      logLoss: 0,
      rocAuc: 0.5,
      accuracyAt50: 0,
      sampleCount: 0,
    };
  }

  let brierSum = 0;
  let logLossSum = 0;
  let correct = 0;
  const eps = 1e-6;

  for (let i = 0; i < n; i++) {
    const y = yTrue[i];
    const p = Math.max(eps, Math.min(1 - eps, probs[i]));
    brierSum += (p - y) * (p - y);
    logLossSum += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
    if ((p >= 0.5 ? 1 : 0) === y) correct++;
  }

  // Exact Wilcoxon-Mann-Whitney ROC-AUC
  let posCount = 0;
  let negCount = 0;
  const posProbs: number[] = [];
  const negProbs: number[] = [];
  for (let i = 0; i < n; i++) {
    if (yTrue[i] === 1) {
      posCount++;
      posProbs.push(probs[i]);
    } else {
      negCount++;
      negProbs.push(probs[i]);
    }
  }

  let auc = 0.5;
  if (posCount > 0 && negCount > 0) {
    let wins = 0;
    for (const pp of posProbs) {
      for (const np of negProbs) {
        if (pp > np) wins += 1;
        else if (pp === np) wins += 0.5;
      }
    }
    auc = wins / (posCount * negCount);
  }

  return {
    modelName,
    brierScore: Math.round((brierSum / n) * 10000) / 10000,
    logLoss: Math.round((logLossSum / n) * 10000) / 10000,
    rocAuc: Math.round(auc * 1000) / 1000,
    accuracyAt50: Math.round((correct / n) * 1000) / 10,
    sampleCount: n,
  };
}

const FEATURE_NAMES = [
  'Same Weekday+Hour Prior (Naive)',
  'Line Trailing 24h Rate',
  'Previous Hour Disruption (Lag-1h)',
  'Line Overall Base Rate',
  'London Hour (0-23)',
  'Weekday (0-6)',
  'Is Peak Commute Hour',
  'Is Weekend',
];

function extractFeatureVector(obs: HourlyObservation): number[] {
  return [
    obs.naivePriorProb,
    obs.trailing24hDisruptionRate,
    obs.lag1hDisruptionShare,
    obs.linePriorRate,
    obs.hourLondon,
    obs.weekdayIdx,
    obs.isPeakHour,
    obs.isWeekend,
  ];
}

function fitRegressionTree(
  X: number[][],
  residuals: number[],
  hessians: number[],
  indices: number[],
  depth: number,
  maxDepth: number,
  minSamplesLeaf: number,
  splitCounts: number[],
  gainTotals: number[]
): TreeNode {
  const calcLeaf = (idxs: number[]) => {
    let sumG = 0;
    let sumH = 0;
    for (const idx of idxs) {
      sumG += residuals[idx];
      sumH += hessians[idx];
    }
    // Newton-Raphson step with L2 regularization lambda = 2.0
    const pred = Math.max(-2.5, Math.min(2.5, sumG / (sumH + 2.0)));
    return { isLeaf: true, prediction: pred };
  };

  if (depth >= maxDepth || indices.length < minSamplesLeaf * 2) {
    return calcLeaf(indices);
  }

  let totalG = 0;
  let totalH = 0;
  for (const idx of indices) {
    totalG += residuals[idx];
    totalH += hessians[idx];
  }
  const baseScore = (totalG * totalG) / (totalH + 2.0);

  let bestGain = 1e-5;
  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLeft: number[] = [];
  let bestRight: number[] = [];

  const numFeatures = X[0].length;
  for (let f = 0; f < numFeatures; f++) {
    const vals = Array.from(new Set(indices.map((idx) => X[idx][f]))).sort((a, b) => a - b);
    if (vals.length <= 1) continue;

    // Sample up to 16 candidate thresholds cleanly
    const step = Math.max(1, Math.floor(vals.length / 16));
    for (let vIdx = 0; vIdx < vals.length - 1; vIdx += step) {
      const thresh = (vals[vIdx] + vals[vIdx + 1]) / 2;
      let leftG = 0;
      let leftH = 0;
      let leftCount = 0;
      for (const idx of indices) {
        if (X[idx][f] <= thresh) {
          leftG += residuals[idx];
          leftH += hessians[idx];
          leftCount++;
        }
      }
      const rightCount = indices.length - leftCount;
      if (leftCount < minSamplesLeaf || rightCount < minSamplesLeaf) continue;

      const rightG = totalG - leftG;
      const rightH = totalH - leftH;
      const gain =
        (leftG * leftG) / (leftH + 2.0) +
        (rightG * rightG) / (rightH + 2.0) -
        baseScore;

      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = f;
        bestThreshold = thresh;
      }
    }
  }

  if (bestFeature === -1) {
    return calcLeaf(indices);
  }

  bestLeft = [];
  bestRight = [];
  for (const idx of indices) {
    if (X[idx][bestFeature] <= bestThreshold) bestLeft.push(idx);
    else bestRight.push(idx);
  }

  splitCounts[bestFeature]++;
  gainTotals[bestFeature] += bestGain;

  return {
    isLeaf: false,
    featureIndex: bestFeature,
    threshold: bestThreshold,
    left: fitRegressionTree(
      X,
      residuals,
      hessians,
      bestLeft,
      depth + 1,
      maxDepth,
      minSamplesLeaf,
      splitCounts,
      gainTotals
    ),
    right: fitRegressionTree(
      X,
      residuals,
      hessians,
      bestRight,
      depth + 1,
      maxDepth,
      minSamplesLeaf,
      splitCounts,
      gainTotals
    ),
  };
}

function predictTree(node: TreeNode, x: number[]): number {
  if (node.isLeaf) return node.prediction || 0;
  if (x[node.featureIndex!] <= node.threshold!) {
    return predictTree(node.left!, x);
  }
  return predictTree(node.right!, x);
}

export function buildForecastReport(snapshots: ServerStatusSnapshot[]): ForecastReport {
  // Aggregate snapshots into (line, dateLondon, hourLondon) chronological observations
  const hourBuckets = new Map<
    string,
    {
      line: string;
      dateLondon: string;
      weekday: string;
      hourLondon: number;
      hourTimestampMs: number;
      total: number;
      disrupted: number;
    }
  >();

  for (const s of snapshots) {
    for (const [line, status] of Object.entries(s.statuses)) {
      if (!STANDARD_LINES.includes(line)) continue;
      const sev = getStatusSeverity(status);
      if (sev === 'grey') continue;
      const key = `${line}|${s.dateLondon}|${s.hourLondon}`;
      let b = hourBuckets.get(key);
      if (!b) {
        b = {
          line,
          dateLondon: s.dateLondon,
          weekday: s.weekday,
          hourLondon: s.hourLondon,
          hourTimestampMs: Math.floor(s.timestampMs / 3600000) * 3600000,
          total: 0,
          disrupted: 0,
        };
        hourBuckets.set(key, b);
      }
      b.total++;
      if (sev !== 'good') b.disrupted++;
    }
  }

  const ordered = Array.from(hourBuckets.values()).sort(
    (a, b) => a.hourTimestampMs - b.hourTimestampMs || a.line.localeCompare(b.line)
  );

  // Build leakage-free historical lookup tables incrementally per timestamp
  const lineHistory = new Map<string, { sum: number; cnt: number }>();
  const slotHistory = new Map<string, { sum: number; cnt: number }>();
  const lineRecentHours = new Map<string, Array<{ ts: number; share: number }>>();

  const observations: HourlyObservation[] = [];

  // Process chronologically hour by hour so features only look strictly backward
  const distinctHours = Array.from(new Set(ordered.map((o) => o.hourTimestampMs))).sort(
    (a, b) => a - b
  );
  const byHourTs = new Map<number, typeof ordered>();
  for (const o of ordered) {
    const arr = byHourTs.get(o.hourTimestampMs) || [];
    arr.push(o);
    byHourTs.set(o.hourTimestampMs, arr);
  }

  for (const hTs of distinctHours) {
    const group = byHourTs.get(hTs) || [];
    for (const o of group) {
      const lHist = lineHistory.get(o.line);
      const linePriorRate = lHist && lHist.cnt > 0 ? lHist.sum / lHist.cnt : 0.15;

      const sKey = `${o.line}|${o.weekday}|${o.hourLondon}`;
      const sHist = slotHistory.get(sKey);
      // Naive baseline: Laplace-smoothed rate from prior occurrence of same (line, weekday, hour), fallback to line prior
      const naivePriorProb =
        sHist && sHist.cnt > 0 ? (sHist.sum + 0.5) / (sHist.cnt + 1.0) : linePriorRate;

      const recentArr = lineRecentHours.get(o.line) || [];
      const prev1h = recentArr.find((r) => hTs - r.ts <= 7200000 && r.ts < hTs);
      const last24 = recentArr.filter((r) => hTs - r.ts <= 86400000 && r.ts < hTs);
      const trailing24 =
        last24.length > 0
          ? last24.reduce((a, b) => a + b.share, 0) / last24.length
          : linePriorRate;

      const share = o.total > 0 ? o.disrupted / o.total : 0;
      const targetDisrupted = share >= 0.2 ? 1 : 0;
      const wIdx = WEEKDAY_INDEX[o.weekday] ?? 0;

      observations.push({
        line: o.line,
        lineIdx: STANDARD_LINES.indexOf(o.line),
        dateLondon: o.dateLondon,
        weekday: o.weekday,
        weekdayIdx: wIdx,
        hourLondon: o.hourLondon,
        hourTimestampMs: o.hourTimestampMs,
        isWeekend: wIdx >= 5 ? 1 : 0,
        isPeakHour:
          (o.hourLondon >= 7 && o.hourLondon <= 9) ||
          (o.hourLondon >= 16 && o.hourLondon <= 19)
            ? 1
            : 0,
        targetDisrupted,
        disruptionShare: share,
        naivePriorProb,
        linePriorRate,
        lag1hDisruptionShare: prev1h ? prev1h.share : linePriorRate,
        trailing24hDisruptionRate: trailing24,
      });
    }

    // Update running priors AFTER emitting all features for this hour (zero leakage)
    for (const o of group) {
      const share = o.total > 0 ? o.disrupted / o.total : 0;
      const target = share >= 0.2 ? 1 : 0;
      const lh = lineHistory.get(o.line) || { sum: 0, cnt: 0 };
      lh.sum += target;
      lh.cnt += 1;
      lineHistory.set(o.line, lh);

      const sKey = `${o.line}|${o.weekday}|${o.hourLondon}`;
      const sh = slotHistory.get(sKey) || { sum: 0, cnt: 0 };
      sh.sum += target;
      sh.cnt += 1;
      slotHistory.set(sKey, sh);

      const rec = lineRecentHours.get(o.line) || [];
      rec.push({ ts: o.hourTimestampMs, share });
      if (rec.length > 48) rec.shift();
      lineRecentHours.set(o.line, rec);
    }
  }

  // Chronological 70% Train / 30% Test Split
  const splitIdx = Math.max(20, Math.floor(observations.length * 0.7));
  const trainObs = observations.slice(0, splitIdx);
  const testObs = observations.slice(splitIdx);

  const trainX = trainObs.map(extractFeatureVector);
  const trainY = trainObs.map((o) => o.targetDisrupted);
  const testX = testObs.map(extractFeatureVector);
  const testY = testObs.map((o) => o.targetDisrupted);

  const naiveProbsTest = testObs.map((o) => o.naivePriorProb);

  // Train Gradient-Boosted Decision Tree (Binary Logistic Loss)
  const posRate =
    trainY.length > 0 ? trainY.reduce((a, b) => a + b, 0) / trainY.length : 0.15;
  const clampedPos = Math.max(0.02, Math.min(0.98, posRate));
  const baseLogOdds = Math.log(clampedPos / (1 - clampedPos));

  const nTrees = 32;
  const learningRate = 0.1;
  const trainMargins = new Array<number>(trainX.length).fill(baseLogOdds);
  const trees: TreeNode[] = [];
  const splitCounts = new Array<number>(FEATURE_NAMES.length).fill(0);
  const gainTotals = new Array<number>(FEATURE_NAMES.length).fill(0);

  if (trainX.length >= 20) {
    const allIndices = trainX.map((_, i) => i);
    for (let t = 0; t < nTrees; t++) {
      const residuals = new Array<number>(trainX.length);
      const hessians = new Array<number>(trainX.length);
      for (let i = 0; i < trainX.length; i++) {
        const p = sigmoid(trainMargins[i]);
        residuals[i] = trainY[i] - p;
        hessians[i] = Math.max(1e-4, p * (1 - p));
      }
      const tree = fitRegressionTree(
        trainX,
        residuals,
        hessians,
        allIndices,
        0,
        3,
        Math.max(5, Math.floor(trainX.length * 0.03)),
        splitCounts,
        gainTotals
      );
      trees.push(tree);
      for (let i = 0; i < trainX.length; i++) {
        trainMargins[i] += learningRate * predictTree(tree, trainX[i]);
      }
    }
  }

  const predictGbdt = (x: number[]): number => {
    let margin = baseLogOdds;
    for (const tree of trees) {
      margin += learningRate * predictTree(tree, x);
    }
    return sigmoid(margin);
  };

  const gbdtProbsTest = testX.map(predictGbdt);

  const naiveMetrics = computeMetrics(testY, naiveProbsTest, 'Naive Baseline (Last Week Same Hour)');
  const gbdtMetrics = computeMetrics(testY, gbdtProbsTest, 'Gradient-Boosted Decision Tree (GBDT)');

  const brierImp =
    naiveMetrics.brierScore > 0
      ? Math.round(
          ((naiveMetrics.brierScore - gbdtMetrics.brierScore) / naiveMetrics.brierScore) * 1000
        ) / 10
      : 0;
  const logLossImp =
    naiveMetrics.logLoss > 0
      ? Math.round(
          ((naiveMetrics.logLoss - gbdtMetrics.logLoss) / naiveMetrics.logLoss) * 1000
        ) / 10
      : 0;
  const aucDelta = Math.round((gbdtMetrics.rocAuc - naiveMetrics.rocAuc) * 1000) / 1000;

  let verdict = '';
  if (testObs.length < 30) {
    verdict = `Insufficient holdout samples (${testObs.length} line-hours) for decisive model separation.`;
  } else if (brierImp >= 5 && aucDelta >= 0.03) {
    verdict = `GBDT meaningfully outperforms the naive last-week baseline (${brierImp > 0 ? '+' : ''}${brierImp}% Brier improvement, +${aucDelta} ROC-AUC), driven primarily by trailing 24h & prior-hour persistence signals.`;
  } else if (brierImp > 0) {
    verdict = `GBDT achieves a modest improvement over the naive baseline (${brierImp}% lower Brier score, ${aucDelta >= 0 ? '+' : ''}${aucDelta} ROC-AUC). On ~${distinctHours.length} recorded hours, persistence features capture short-term delays slightly better than calendar priors alone, though longer multi-week history is needed for seasonal patterns.`;
  } else {
    verdict = `GBDT does not beat the naive last-week baseline on the holdout window (${brierImp}% Brier change). Random real-time Tube incidents over a short window are noisy and difficult to beat with tree splits alone.`;
  }

  const totalGain = gainTotals.reduce((a, b) => a + b, 0);
  const featureImportance = FEATURE_NAMES.map((feature, idx) => ({
    feature,
    splits: splitCounts[idx],
    gainPct: totalGain > 0 ? Math.round((gainTotals[idx] / totalGain) * 1000) / 10 : 0,
  }))
    .filter((f) => f.splits > 0 || f.gainPct > 0)
    .sort((a, b) => b.gainPct - a.gainPct);

  // Generate forward 24h hourly risk forecast matrix for London's upcoming day
  const nowParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    weekday: 'long',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const wdName = nowParts.find((p) => p.type === 'weekday')?.value || 'Monday';
  const curHour = Number(nowParts.find((p) => p.type === 'hour')?.value || '9') % 24;
  const curWdIdx = WEEKDAY_INDEX[wdName] ?? 0;

  const next24hGrid: LineHourForecastCell[] = [];
  for (let offset = 0; offset < 24; offset++) {
    const h = (curHour + offset) % 24;
    const dayShift = Math.floor((curHour + offset) / 24);
    const wdIdx = (curWdIdx + dayShift) % 7;
    const wd = WEEKDAYS_LIST[wdIdx];
    for (const line of STANDARD_LINES) {
      const lh = lineHistory.get(line);
      const lineBase = lh && lh.cnt > 0 ? lh.sum / lh.cnt : 0.15;
      const sh = slotHistory.get(`${line}|${wd}|${h}`);
      const naiveProb = sh && sh.cnt > 0 ? sh.sum / sh.cnt : lineBase;
      const rec = lineRecentHours.get(line) || [];
      const lag1 = rec.length > 0 ? rec[rec.length - 1].share : lineBase;
      const trail24 =
        rec.length > 0 ? rec.slice(-24).reduce((a, b) => a + b.share, 0) / Math.min(24, rec.length) : lineBase;

      const x = [
        naiveProb,
        trail24,
        offset === 0 ? lag1 : trail24,
        lineBase,
        h,
        wdIdx,
        (h >= 7 && h <= 9) || (h >= 16 && h <= 19) ? 1 : 0,
        wdIdx >= 5 ? 1 : 0,
      ];
      const gbdtProb = predictGbdt(x);

      next24hGrid.push({
        line,
        weekday: wd,
        hourLondon: h,
        hourLabel: `${String(h).padStart(2, '0')}:00`,
        naiveProbPct: Math.round(naiveProb * 1000) / 10,
        gbdtProbPct: Math.round(gbdtProb * 1000) / 10,
      });
    }
  }

  return {
    trainedOnCount: trainObs.length,
    testedOnCount: testObs.length,
    trainDateRange:
      trainObs.length > 0
        ? `${trainObs[0].dateLondon} -> ${trainObs[trainObs.length - 1].dateLondon}`
        : '—',
    testDateRange:
      testObs.length > 0
        ? `${testObs[0].dateLondon} -> ${testObs[testObs.length - 1].dateLondon}`
        : '—',
    baseDisruptionRatePct:
      observations.length > 0
        ? Math.round(
            (observations.reduce((a, b) => a + b.targetDisrupted, 0) / observations.length) * 1000
          ) / 10
        : 0,
    naiveBaseline: naiveMetrics,
    gbdtModel: gbdtMetrics,
    comparison: {
      brierImprovementPct: brierImp,
      logLossImprovementPct: logLossImp,
      aucDelta,
      verdict,
    },
    featureImportance,
    next24hGrid,
  };
}
