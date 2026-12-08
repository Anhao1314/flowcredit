import assert from "node:assert/strict";
import test from "node:test";
import { listWorkflows, runWorkflow } from "../src/workflows/index.js";

function fakeTools(overrides = {}) {
  const calls = [];
  const handlers = {
    assess_public_company: async () => ({
      ok: true,
      company: { name: "CoreWeave", ticker: "CRWV" },
      draft: { label: "CoreWeave", periodStart: "2026-09-01", periodEnd: "2026-09-30", revenueUsd: 1_200_000_000, cashAndCashEquivalentsUsd: 4_000_000_000, totalDebtUsd: 47_000_000_000, interestExpenseUsd: 250_000_000, operatingIncomeUsd: 60_000_000 },
      derived: { basis: "10-Q 2026-09-30" },
      capitalStructure: { score: 28.4, cciCap: 650 },
      missingInputs: ["inputTokensM", "outputTokensM", "gpuHours", "repaymentRatePct"],
      facts: [],
      sources: []
    }),
    validate_draft: async () => ({ ok: true, missingInputs: ["inputTokensM", "outputTokensM", "gpuHours", "repaymentRatePct", "payingCustomers"] }),
    fetch_public_commitments: async () => ({
      ok: true,
      company: { name: "CoreWeave", ticker: "CRWV" },
      commitments: { aggregateCommittedSpendUsd: 90_000_000_000, twelveMonthCommittedSpendUsd: 7_000_000_000, liquidityUsd: 14_000_000_000, commitmentCoverageConservativeX: 2 },
      filing: { form: "10-Q", filed: "2026-11-05" }
    }),
    query_governance_events: async () => ({ ok: true, events: [{ eventDate: "2026-10-01", person: "Jane Doe", role: "CFO", type: "appointment" }] }),
    build_research_panel: async () => ({
      ok: true, panelId: "rp-test", labelStatus: "proxy-market",
      resolved: [{ ticker: "CRWV", name: "CoreWeave", cik: 1 }],
      failures: [{ ticker: "BAD", code: "COMPANY_NOT_FOUND", message: "not found" }],
      marketFailures: [{ ticker: "CRWV", code: "PRICE_MISSING", message: "no closes" }],
      stats: {
        companies: 12, observations: 96, quarters: 8, ddCoverage: 0, labeledObservations: 96,
        featureCoverage: { grossMarginPct: 90, commitmentCoverageX: 0 }
      }
    }),
    factor_report: async () => ({
      ok: true, labelStatus: "proxy-market",
      benchmark: { factor: "dd", periods: 6, meanIc: 0.14, tStat: 1.4 },
      multipleTesting: { factors: [{ factor: "grossMarginPct", tStat: 2.1, pRaw: 0.036, pAdjusted: 0.11, significantRaw: true, significantAdjusted: false }], method: { familySize: 2, alpha: 0.05 } },
      icSummary: [{ factor: "grossMarginPct", periods: 6, meanIc: 0.31, tStat: 2.1 }]
    }),
    build_scoring_model: async () => ({ ok: true, model: { factors: [{ factor: "grossMarginPct", weight: 0.4, sign: 1 }], walkForward: { compositeIc: 0.18, ddIc: 0.12 } } }),
    replay_report: async () => ({ ok: true, labelStatus: "proxy-market", rates: { recall: 0.88, falsePositiveRate: 0.79, precision: 0.5 } }),
    calibration_report: async () => ({ ok: true, baseRate: 0.023, baseRateCi95: { lower: 0.008, upper: 0.066 }, brier: { inSample: 0.022 }, walkForward: { status: "insufficient positives" }, monotonicity: { ok: false } }),
    assess_prompt: async () => ({
      assessed: true,
      merged: { label: "Acme Inference", taskType: "inference", gpuModel: "h100-equivalent", revenueUsd: 100000, repaymentRatePct: 96, payingCustomers: 168 },
      extracted: { revenueUsd: 100000 },
      matchedFields: ["revenueUsd", "repaymentRatePct", "payingCustomers"],
      warnings: [],
      TAI: 93.8, CCI: 929, riskGrade: "A", decisionStatus: "insufficient-evidence", readinessStatus: "limited", evidenceStrength: "low",
      missingByGroup: { "Credit profile": ["overdue30Pct"] }, requiredActions: [],
      authoritative: { assessmentFingerprint: "sha256:test" }
    }),
    check_predictions: async () => ({
      ok: true,
      summary: { total: 2, pass: 1, fail: 0, pending: 1, unverifiable: 0 },
      predictions: [{ subject: { ticker: "ANT" }, metric: "commitmentCoverage", status: "pending", claim: "coverage >= 1.0" }],
      dataNotes: []
    }),
    ...overrides
  };
  return {
    calls,
    execute: async (name, args) => {
      calls.push({ name, args });
      const handler = handlers[name];
      if (!handler) throw new Error("unexpected tool " + name);
      return handler(args);
    }
  };
}

test("workflow registry exposes the six frozen workflows", () => {
  const ids = listWorkflows().map(item => item.id);
  assert.deepEqual(ids, [
    "company-quick-assessment", "public-company-deep-dive", "full-credit-assessment", "quant-research", "prediction-referee", "data-health"
  ]);
  for (const workflow of listWorkflows()) assert.equal(workflow.inputSchema.type, "object");
});

test("company quick assessment discovers SEC data before asking for operating fields", async () => {
  const tools = fakeTools();
  const result = await runWorkflow("company-quick-assessment", { company: "CRWV" }, { tools });
  assert.equal(result.ok, true);
  assert.equal(result.workflow, "company-quick-assessment");
  assert.equal(result.tool, "assess_public_company");
  assert.match(result.answer, /自动发现/);
  assert.match(result.answer, /还差 3 项经营数据/);
  assert.ok(result.draft.revenueUsd > 0);
  assert.deepEqual(tools.calls.map(call => call.name), ["assess_public_company", "validate_draft"]);
});

test("public-company deep dive composes SEC, commitments and governance without inventing data", async () => {
  const tools = fakeTools();
  const result = await runWorkflow("public-company-deep-dive", { company: "CRWV" }, { tools });
  assert.equal(result.ok, true);
  assert.equal(result.workflow, "public-company-deep-dive");
  assert.match(result.answer, /算力\/租赁承诺/);
  assert.match(result.answer, /\$90\.00B/);
  assert.match(result.answer, /治理 \/ 关键人事件/);
  assert.match(result.answer, /Jane Doe/);
  assert.deepEqual(result.steps.map(step => step.tool), [
    "assess_public_company", "validate_draft", "fetch_public_commitments", "query_governance_events"
  ]);
});

test("quant research composes panel, factor, model, replay and calibration with honest caveats", async () => {
  const tools = fakeTools();
  const result = await runWorkflow("quant-research", { periods: 24 }, { tools });
  assert.equal(result.ok, true);
  assert.equal(result.workflow, "quant-research");
  assert.match(result.answer, /量化研究裁决/);
  assert.match(result.answer, /grossMarginPct/);
  assert.match(result.answer, /历史回放/);
  assert.match(result.answer, /校准表/);
  assert.match(result.answer, /不是信用事件/);
  assert.match(result.answer, /因子诊断/);
  assert.match(result.answer, /DD 基准/);
  assert.match(result.answer, /公开面板不可算的引擎分量/);
  assert.equal(result.panelId, "rp-test");
  assert.equal(result.diagnostics.rows.length, 1);
  assert.equal(result.diagnostics.rows[0].significantAdjusted, false);
  assert.deepEqual(result.diagnostics.adjustedSignificant, []);
});

test("full credit assessment returns the deterministic report and authority", async () => {
  const tools = fakeTools();
  const result = await runWorkflow("full-credit-assessment", { prompt: "月收入 100000 美元，回款率 96%，客户 168 家" }, { tools });
  assert.equal(result.ok, true);
  assert.equal(result.workflow, "full-credit-assessment");
  assert.equal(result.status, "insufficient-evidence");
  assert.match(result.answer, /初步风险评估/);
  assert.match(result.answer, /TAI|CCI|929/);
  assert.equal(result.assessment.authoritative.assessmentFingerprint, "sha256:test");
  assert.deepEqual(result.steps.map(step => step.tool), ["assess_prompt"]);
});

test("prediction referee reports pass/fail/pending/unverifiable without rewriting the ledger", async () => {
  const tools = fakeTools();
  const result = await runWorkflow("prediction-referee", {}, { tools });
  assert.equal(result.ok, true);
  assert.equal(result.workflow, "prediction-referee");
  assert.match(result.answer, /预测裁判/);
  assert.match(result.answer, /PASS 1/);
  assert.match(result.answer, /pending/);
  assert.match(result.answer, /FAIL 是永久记录/);
});

test("data health reports coverage gaps without filling missing values", async () => {
  const tools = fakeTools();
  const result = await runWorkflow("data-health", { periods: 24 }, { tools });
  assert.equal(result.ok, true);
  assert.equal(result.workflow, "data-health");
  assert.match(result.answer, /数据健康检查/);
  assert.match(result.answer, /DD 覆盖：0\/96/);
  assert.match(result.answer, /特征覆盖不足/);
  assert.match(result.answer, /commitmentCoverageX：0\/96/);
  assert.match(result.answer, /价格\/市值失败/);
  assert.match(result.answer, /不是 0 风险/);
});

test("unknown workflow and invalid input fail closed", async () => {
  const tools = fakeTools();
  const missing = await runWorkflow("does-not-exist", {}, { tools });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "WORKFLOW_NOT_FOUND");
  assert.equal(missing.status, 404);

  const invalid = await runWorkflow("company-quick-assessment", { company: "" }, { tools });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "INVALID_INPUT");
});
