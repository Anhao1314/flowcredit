import assert from "node:assert/strict";
import test from "node:test";
import { buildFactorDiagnostics, renderFactorDiagnostics, ENGINE_COMPONENT_REQUIREMENTS } from "../src/workflows/factor-diagnostics.js";

function report(overrides = {}) {
  return {
    labelStatus: "credit-events",
    labels: { source: "credit-events-file", periods: 6 },
    benchmark: { factor: "dd", periods: 6, meanIc: 0.25, icir: 0.8, tStat: 2.9 },
    multipleTesting: {
      factors: [
        { factor: "assetTurnoverX", tStat: 5.63, pRaw: 0.000001, pAdjusted: 0.000013, significantRaw: true, significantAdjusted: true },
        { factor: "grossMarginPct", tStat: -2.63, pRaw: 0.0085, pAdjusted: 0.11, significantRaw: true, significantAdjusted: false },
        { factor: "marginSlopePctPerQ", tStat: 1.6, pRaw: 0.11, pAdjusted: 1, significantRaw: false, significantAdjusted: false }
      ],
      method: { name: "bonferroni-x-effective-family", alpha: 0.05, nominalTrials: 3, effectiveTrials: 2.4, familySize: 3 }
    },
    icSummary: [
      { factor: "assetTurnoverX", periods: 6, meanIc: 0.456, icir: 1.2, tStat: 5.63 },
      { factor: "grossMarginPct", periods: 6, meanIc: -0.435, icir: -0.9, tStat: -2.63 },
      { factor: "marginSlopePctPerQ", periods: 6, meanIc: 0.433, icir: 0.6, tStat: 1.6 }
    ],
    ...overrides
  };
}

test("diagnostics rank factors by absolute IC and carry adjusted significance only", () => {
  const diagnostics = buildFactorDiagnostics(report());
  assert.equal(diagnostics.version, "flowcredit.factor_diagnostics/v0.2");
  assert.deepEqual(diagnostics.rows.map(row => row.factor), ["assetTurnoverX", "grossMarginPct", "marginSlopePctPerQ"]);
  assert.deepEqual(diagnostics.adjustedSignificant, ["assetTurnoverX"]);
  assert.deepEqual(diagnostics.rawSignificant, ["assetTurnoverX", "grossMarginPct"]);
  const row = diagnostics.rows[0];
  assert.equal(row.significantAdjusted, true);
  assert.equal(row.incrementalAbsIcVsDd, 0.206);
});

test("diagnostics never claim incremental significance and always disclose proxy labels", () => {
  const diagnostics = buildFactorDiagnostics(report({
    labelStatus: "proxy-market",
    labels: { source: "proxy-market", periods: 6 }
  }));
  assert.ok(diagnostics.caveats.some(line => /市场代理/.test(line)));
  assert.ok(diagnostics.caveats.some(line => /不是增量检验/.test(line)));
  assert.ok(diagnostics.caveats.some(line => /significantAdjusted/.test(line)));
});

test("engine components unavailable from the public panel are listed honestly", () => {
  const diagnostics = buildFactorDiagnostics(report());
  assert.equal(ENGINE_COMPONENT_REQUIREMENTS.length, 5);
  assert.deepEqual(diagnostics.notComputable.map(item => item.component), [
    "tokenActivity", "repayment", "customer", "economics", "continuity"
  ]);
  for (const item of diagnostics.notComputable) assert.match(item.reason, /经营 intake/);
});

test("missing labels or empty summaries produce no fabricated IC", () => {
  const diagnostics = buildFactorDiagnostics({ labelStatus: "unavailable", icSummary: [], benchmark: null });
  assert.deepEqual(diagnostics.rows, []);
  assert.equal(diagnostics.benchmark, null);
  assert.equal(diagnostics.adjustedSignificant.length, 0);
  const text = renderFactorDiagnostics(diagnostics);
  assert.match(text, /DD 基准：不可用（逐期截面可用 DD 观测不足 3 个/);
  assert.match(text, /没有可报告的因子/);
  assert.match(text, /校正后显著：无/);
});

test("diagnostics expose per-period DD gaps and missing reasons from panel stats", () => {
  const diagnostics = buildFactorDiagnostics(report(), {
    panelStats: {
      observations: 96,
      ddCoverage: 20,
      ddCoverageByPeriod: {
        "2026-06-30": { observations: 12, ddUsable: 2, labeled: 12, ddLabeled: 2 },
        "2026-09-30": { observations: 12, ddUsable: 4, labeled: 12, ddLabeled: 4 }
      },
      ddReasons: { "no-debt": 76 }
    }
  });
  assert.equal(diagnostics.ddCoverage, 20);
  assert.equal(diagnostics.ddObservations, 96);
  assert.deepEqual(diagnostics.ddWeakPeriods.map(item => item.period), ["2026-06-30"]);
  assert.equal(diagnostics.ddReasons["no-debt"], 76);
  const text = renderFactorDiagnostics(diagnostics);
  assert.match(text, /DD 覆盖：20\/96/);
  assert.match(text, /标签期 DD 不足 3：2026-06-30=2\/12/);
  assert.match(text, /DD 缺失原因：no-debt 76/);
});

test("proxy companion computes Δ|IC| vs DD separately from the primary event labels", () => {
  const diagnostics = buildFactorDiagnostics(report({
    labels: { source: "credit-events-file", periods: 24, positives: 1, variancePeriods: 1 },
    proxyCompanion: {
      labelStatus: "proxy-market",
      labels: { source: "proxy-market", periods: 20 },
      benchmark: { factor: "dd", periods: 16, meanIc: 0.116, icir: 0.197, tStat: 0.786 },
      icSummary: [{ factor: "grossMarginPct", periods: 20, meanIc: 0.435, tStat: 2.63 }],
      multipleTesting: { factors: [{ factor: "grossMarginPct", significantAdjusted: true }] }
    }
  }));
  assert.ok(diagnostics.proxyCompanion);
  assert.equal(diagnostics.proxyCompanion.benchmark.meanIc, 0.116);
  assert.equal(diagnostics.proxyCompanion.rows[0].incrementalAbsIcVsDd, 0.319);
  const text = renderFactorDiagnostics(diagnostics);
  assert.match(text, /主标签正例：1；有标签方差期数：1/);
  assert.match(text, /代理标签伴随诊断/);
  assert.match(text, /代理标签 DD 基准：meanIC 0.116（16 期）/);
  assert.match(text, /Δ\|IC\| vs DD \+0.319/);
  assert.match(text, /不是主证据/);
});

test("renderer surfaces family size and adjusted factors", () => {
  const text = renderFactorDiagnostics(buildFactorDiagnostics(report()));
  assert.match(text, /资产周转|assetTurnoverX/);
  assert.match(text, /校正后显著：assetTurnoverX/);
  assert.match(text, /family size 3/);
  assert.match(text, /公开面板不可算的引擎分量/);
});