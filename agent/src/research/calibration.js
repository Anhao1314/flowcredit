/*
 * agent/src/research/calibration.js — 校准层 v0.2（分数桶 × 事件率，纯确定性）
 *
 * v0.2 增补：Wilson 95% 区间、Brier 分解 + leave-one-out、chronological walk-forward
 * （正例不足即标状态、不作证据）、严格 vs 广义标签敏感性对照。全部仍是描述统计。
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只做描述性校准表，不拟合概率模型：桶内事件率就是该桶的描述统计，
 *      不宣称"校准完成的概率"；Brier/基准仅作参考，且明确标注为样本内（乐观）。
 *   2. 标签优先级与回放器一致：信用事件标签（labelCreditEvent）> 市场代理标签；
 *      两源混用会在报告中显式拆分计数（labelSource）。
 *   3. 样本不足时如实展示空桶：n=0 的桶不填 0%，而是 null + "insufficient sample"。
 *   4. 单调性只作红旗提示（分数越高事件率应越低），不做强制修正——
 *      小样本噪声下违反单调性本身就是诚实的信息。
 *   5. 不改评分、不写权威字段；校准表是研究工件。
 */

import { computeCapitalStructure } from "../risk-core-v021.js";
import { replayDraftFromObservation } from "./replay.js";
import { CAPITAL_STRUCTURE_VERSION } from "../rules-v021.js";

export const CALIBRATION_VERSION = "flowcredit.calibration/v0.2.0";

/** cap 桶（由低到高；cap 越低 = 引擎给的评级上限越紧）。 */
export const CAP_BUCKETS = Object.freeze([
  { label: "≤550（C 上限）", max: 550 },
  { label: "551–650", max: 650 },
  { label: "651–800", max: 800 },
  { label: "801–950", max: 950 },
  { label: "951–1000", max: 1000 }
]);

const finite = value => typeof value === "number" && Number.isFinite(value);
const Z_95 = 1.959963984540054;
const round3 = value => Math.round(value * 1000) / 1000;

/** Wilson score interval for a binomial proportion (deterministic, no resampling). */
function wilsonInterval(positives, n) {
  if (!n) return null;
  const p = positives / n;
  const denominator = 1 + (Z_95 * Z_95) / n;
  const center = (p + (Z_95 * Z_95) / (2 * n)) / denominator;
  const half = (Z_95 * Math.sqrt((p * (1 - p)) / n + (Z_95 * Z_95) / (4 * n * n))) / denominator;
  return { lower: round3(Math.max(0, center - half)), upper: round3(Math.min(1, center + half)) };
}

function bucketIndexFor(cap) {
  for (let index = 0; index < CAP_BUCKETS.length; index += 1) {
    if (cap <= CAP_BUCKETS[index].max) return index;
  }
  return CAP_BUCKETS.length - 1;
}

/** 同一批行按不同标签口径汇总：只做描述统计，供标签敏感性对照。 */
function summarizeLabelView(rows, labeledKey, outcomeKey) {
  const selected = rows.filter(row => row[labeledKey]);
  const positives = selected.filter(row => row[outcomeKey] === 1).length;
  const base = selected.length ? positives / selected.length : null;
  const buckets = CAP_BUCKETS.map((bucket, index) => {
    const inBucket = selected.filter(row => bucketIndexFor(row.cap) === index);
    const hits = inBucket.filter(row => row[outcomeKey] === 1).length;
    return {
      label: bucket.label,
      n: inBucket.length,
      positives: hits,
      eventRate: inBucket.length ? round3(hits / inBucket.length) : null
    };
  });
  let brier = null;
  if (selected.length) {
    const sum = selected.reduce((total, row) => {
      const bucket = buckets[bucketIndexFor(row.cap)];
      return total + ((bucket.eventRate ?? base) - row[outcomeKey]) ** 2;
    }, 0);
    brier = round3(sum / selected.length);
  }
  return {
    n: selected.length,
    positives,
    baseRate: base == null ? null : round3(base),
    baseRateCi95: wilsonInterval(positives, selected.length),
    brierInSample: brier,
    buckets
  };
}

/**
 * 输入面板（store 里的 panel），输出校准表：
 * 每个 cap 桶的 n / positives / eventRate + Brier（样本内）/ 基准率 + 单调性红旗。
 */
export function buildCalibrationReport(panel) {
  const observations = Array.isArray(panel?.observations) ? panel.observations : [];
  const rows = [];
  const skippedNoCapitalData = [];
  for (const item of observations) {
    const result = computeCapitalStructure(replayDraftFromObservation(item));
    if (!result) { skippedNoCapitalData.push({ ticker: item.ticker, periodEnd: item.periodEnd }); continue; }
    const creditLabel = item.labelCreditEvent === 0 || item.labelCreditEvent === 1 ? item.labelCreditEvent : null;
    const distressLabel = item.labelDistressEvent === 0 || item.labelDistressEvent === 1 ? item.labelDistressEvent : null;
    const labeled = creditLabel !== null || finite(item.labelForwardReturnPct);
    const outcome = creditLabel !== null ? creditLabel : item.labelDistressed === true ? 1 : 0;
    rows.push({
      ticker: item.ticker, periodEnd: item.periodEnd,
      cap: result.cap, score: result.score,
      labeled, outcome,
      labelSource: creditLabel !== null ? "credit-event" : labeled ? "proxy-market" : "none",
      distressLabeled: distressLabel !== null || labeled,
      distressOutcome: distressLabel !== null ? distressLabel : outcome
    });
  }

  const labeled = rows.filter(row => row.labeled);
  const positives = labeled.filter(row => row.outcome === 1).length;
  const baseRate = labeled.length ? positives / labeled.length : null;

  const buckets = CAP_BUCKETS.map((bucket, index) => {
    const inBucket = labeled.filter(row => bucketIndexFor(row.cap) === index);
    const hits = inBucket.filter(row => row.outcome === 1).length;
    return {
      label: bucket.label,
      capMax: bucket.max,
      n: inBucket.length,
      positives: hits,
      eventRate: inBucket.length ? Math.round(hits / inBucket.length * 1000) / 1000 : null,
      eventRateCi95: inBucket.length ? wilsonInterval(hits, inBucket.length) : null,
      note: inBucket.length ? null : "insufficient sample"
    };
  });

  const populated = buckets.filter(bucket => bucket.n > 0);
  const violations = [];
  for (let index = 1; index < populated.length; index += 1) {
    if (populated[index].eventRate > populated[index - 1].eventRate) {
      violations.push(`${populated[index - 1].label} → ${populated[index].label}（事件率上升）`);
    }
  }

  // Brier：样本内用桶内事件率当概率——只作参考，明确标注乐观。
  // 另加 Murphy 分解与 leave-one-out Brier：前者说明“可靠性/分辨率/不确定性”结构，
  // 后者用留一桶率给出一个不那么乐观的诚实参考。
  let brier = null;
  let baseRateBrier = null;
  let decomposition = null;
  let leaveOneOut = null;
  if (labeled.length) {
    const brierSum = labeled.reduce((sum, row) => {
      const bucket = buckets[bucketIndexFor(row.cap)];
      const probability = bucket.eventRate ?? baseRate;
      return sum + (probability - row.outcome) ** 2;
    }, 0);
    brier = round3(brierSum / labeled.length);
    baseRateBrier = round3(labeled.reduce((sum, row) => sum + (baseRate - row.outcome) ** 2, 0) / labeled.length);

    let reliability = 0;
    let resolution = 0;
    for (const bucket of buckets) {
      if (!bucket.n) continue;
      const observed = bucket.positives / bucket.n;
      const predicted = bucket.eventRate;
      reliability += (bucket.n / labeled.length) * (predicted - observed) ** 2;
      resolution += (bucket.n / labeled.length) * (observed - baseRate) ** 2;
    }
    const uncertainty = baseRate * (1 - baseRate);
    decomposition = {
      reliability: round3(reliability),
      resolution: round3(resolution),
      uncertainty: round3(uncertainty),
      brierCheck: round3(reliability - resolution + uncertainty),
      note: "in-sample Murphy decomposition; reliability is 0 by construction because each bucket's predicted probability equals its own event rate; resolution/uncertainty are descriptive"
    };

    if (labeled.length >= 2) {
      const bucketStats = buckets.map(bucket => ({ n: bucket.n, positives: bucket.positives }));
      let looSum = 0;
      for (const row of labeled) {
        const stats = bucketStats[bucketIndexFor(row.cap)];
        const probability = stats.n > 1
          ? (stats.positives - row.outcome) / (stats.n - 1)
          : (positives - row.outcome) / (labeled.length - 1);
        looSum += (probability - row.outcome) ** 2;
      }
      leaveOneOut = {
        score: round3(looSum / labeled.length),
        note: "leave-one-out bucket event rates; singleton buckets fall back to the overall leave-one-out base rate; still small-sample"
      };
    }
  }

  const byLabelSource = { "credit-event": 0, "proxy-market": 0, none: 0 };
  for (const row of rows) byLabelSource[row.labelSource] += 1;

  // 标签敏感性：严格信用事件 vs 广义困境事件。两个口径都只是描述统计，
  // 差异本身是信息（listing-deficiency 会让宽口径正例变多、口径间不可混用）。
  const strictView = summarizeLabelView(rows, "labeled", "outcome");
  const distressView = summarizeLabelView(rows, "distressLabeled", "distressOutcome");
  const distressFieldCoverage = observations.filter(item =>
    item.labelDistressEvent === 0 || item.labelDistressEvent === 1
  ).length;
  const labelSensitivity = {
    strict: strictView,
    distress: distressView,
    delta: {
      positives: distressView.positives - strictView.positives,
      baseRate: strictView.baseRate != null && distressView.baseRate != null
        ? round3(distressView.baseRate - strictView.baseRate)
        : null
    },
    note: !distressFieldCoverage
      ? "No labelDistressEvent fields in this panel; the broad view falls back to the strict view."
      : distressView.positives === strictView.positives
        ? "Both views have the same positives in this scored sample; no listing-deficiency notice lands in it, so this is not evidence of label equivalence."
        : "strict = labelCreditEvent (bankruptcy/restructuring/actual delisting/default/distress-sale); broad = labelDistressEvent (adds listing-deficiency notices). Both views are descriptive and must not be mixed."
  };

  // Walk-forward：按 periodEnd 时间顺序 50/50 切分；早期桶率拟合，后期计分。
  // 正例不足时只报状态，不把它当证据。
  const chronological = [...labeled].sort((a, b) =>
    String(a.periodEnd).localeCompare(String(b.periodEnd)) || String(a.ticker).localeCompare(String(b.ticker))
  );
  const splitIndex = Math.floor(chronological.length / 2);
  const train = chronological.slice(0, splitIndex);
  const test = chronological.slice(splitIndex);
  const trainCounts = CAP_BUCKETS.map(() => ({ n: 0, positives: 0 }));
  for (const row of train) {
    const index = bucketIndexFor(row.cap);
    trainCounts[index].n += 1;
    trainCounts[index].positives += row.outcome;
  }
  const trainPositives = train.reduce((sum, row) => sum + row.outcome, 0);
  const testPositives = test.reduce((sum, row) => sum + row.outcome, 0);
  const trainBaseRate = train.length ? trainPositives / train.length : null;
  const probabilityFor = row => {
    const counts = trainCounts[bucketIndexFor(row.cap)];
    return counts.n > 0 ? counts.positives / counts.n : trainBaseRate;
  };
  let walkForwardBucketBrier = null;
  let walkForwardBaseBrier = null;
  const walkForwardStatus = !train.length || !test.length
    ? "insufficient sample"
    : trainPositives === 0 || testPositives === 0
      ? "insufficient positives"
      : "reported";
  if (walkForwardStatus === "reported") {
    walkForwardBucketBrier = round3(test.reduce((sum, row) => sum + (probabilityFor(row) - row.outcome) ** 2, 0) / test.length);
    walkForwardBaseBrier = round3(test.reduce((sum, row) => sum + (trainBaseRate - row.outcome) ** 2, 0) / test.length);
  }
  const walkForward = {
    split: "chronological 50/50 by periodEnd",
    train: { n: train.length, positives: trainPositives, baseRate: trainBaseRate == null ? null : round3(trainBaseRate) },
    test: { n: test.length, positives: testPositives, baseRate: test.length ? round3(testPositives / test.length) : null },
    brier: { bucketModel: walkForwardBucketBrier, baseRateReference: walkForwardBaseBrier },
    status: walkForwardStatus,
    note: walkForwardStatus === "reported"
      ? "walk-forward uses earlier observations to set bucket rates and later observations to score them; still small-sample"
      : "not reported as evidence because train/test lacks positives or samples"
  };

  return {
    version: CALIBRATION_VERSION,
    labelStatus: panel.labelStatus ?? null,
    capitalStructure: CAPITAL_STRUCTURE_VERSION,
    coverage: {
      observations: observations.length,
      scored: rows.length,
      labeled: labeled.length,
      skippedNoCapitalData: skippedNoCapitalData.length,
      labelSources: byLabelSource
    },
    baseRate,
    baseRateCi95: wilsonInterval(positives, labeled.length),
    confidenceIntervals: { method: "wilson", level: 0.95, note: "descriptive binomial intervals; small n makes them wide" },
    brier: {
      inSample: brier,
      baseRateReference: baseRateBrier,
      leaveOneOut,
      decomposition,
      note: "in-sample bucket rates are optimistic; leave-one-out is the less optimistic reference; not a validated probability model"
    },
    buckets,
    walkForward,
    labelSensitivity,
    monotonicity: {
      ok: violations.length === 0,
      violations,
      note: violations.length ? "event rate should fall as the cap rises; violations are disclosed, not smoothed" : null
    },
    skippedNoCapitalData,
    honestNotes: [
      "Descriptive calibration table only: bucket event rates are sample statistics, not fitted default probabilities.",
      "Wilson 95% intervals are descriptive; with small n they are wide and are not a fitted probability model.",
      "The Brier decomposition is in-sample and its reliability term is 0 by construction; leave-one-out Brier is the less optimistic reference.",
      "Walk-forward is reported with an explicit status; 'insufficient positives' means it is not evidence.",
      "Label sensitivity is a side-by-side descriptive table: strict credit events vs broad distress events are different definitions and must not be mixed.",
      "Samples are small (often one credit event); any single bucket rate is indicative at best.",
      "Brier scores are in-sample and optimistic; the base-rate Brier is the naive reference.",
      "No PD / expected-loss output: the engine's red line; this table does not lift it.",
      ...(labeled.length > 0 && positives === 0
        ? ["No positive labels in this panel window — rebuild with a deeper period window (up to 24 quarters) so historical credit events are in-sample."]
        : [])
    ]
  };
}
