import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import test, { after } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const runtime = await mkdtemp(join(tmpdir(), "flowcredit-finch-intents-"));
process.env.NODE_ENV = "test";
process.env.FC_RUNTIME_ROOT = runtime;
const { createFlowCreditServer } = await import("../src/server.js");

const apiKey = "finch-intents-fixture-key";
const secEdgar = {
  lookupPublicCompany: async ({ query }) => {
    const text = String(query || "").toUpperCase();
    if (!text.includes("COREWEAVE") && text !== "CRWV") return { ok: false, message: "company not found" };
    return {
      ok: true,
      company: { name: "CoreWeave", ticker: "CRWV", cik: 1769628 },
      facts: [
        { field: "revenueUsd", label: "Revenue", value: 123456789, unit: "USD", periodEnd: "2026-09-30", filed: "2026-11-05", form: "10-Q", sourceUrl: "https://sec.example/1" },
        { field: "cashUsd", label: "Cash", value: 9876543, unit: "USD", periodEnd: "2026-09-30", filed: "2026-11-05", form: "10-Q", sourceUrl: "https://sec.example/2" }
      ],
      missing: [],
      sources: [{ url: "https://sec.example", retrievedAt: "2026-12-07T00:00:00Z", sha256: "abc", bytes: 1 }]
    };
  }
};

const researchService = {
  buildPanel: async ({ periods }) => ({ ok: true, panelId: `test-panel-${periods}` }),
  replayReport: ({ panelId }) => ({
    ok: true, panelId, labelStatus: "proxy-market",
    coverage: { scored: 129, labeled: 119, skippedNoCapitalData: 83 },
    rates: { recall: 0.88, falsePositiveRate: 0.798, precision: 0.5 }
  }),
  calibrationReport: ({ panelId }) => ({
    ok: true, panelId, coverage: { labeled: 129 }, baseRate: 0.023,
    baseRateCi95: { lower: 0.008, upper: 0.066 },
    brier: { inSample: 0.022, baseRateReference: 0.023, leaveOneOut: { score: 0.023 } },
    walkForward: { status: "insufficient positives" },
    monotonicity: { ok: false }
  }),
  factorReport: ({ panelId }) => ({
    ok: true, panelId, observations: 67, labelStatus: "proxy-market",
    labels: { periods: 6 },
    icSummary: [
      { factor: "grossMarginPct", periods: 6, meanIc: 0.31, icir: 0.42, tStat: 2.1 },
      { factor: "assetTurnoverX", periods: 6, meanIc: 0.22, icir: 0.3, tStat: 1.7 }
    ]
  }),
  buildScoringModel: ({ panelId }) => ({
    ok: true, panelId,
    model: {
      status: "research-draft", labelStatus: "proxy-market",
      sampleWindow: { companies: 12, observations: 67 },
      factors: [
        { factor: "grossMarginPct", weight: 0.4, sign: 1, meanIc: 0.31 },
        { factor: "assetTurnoverX", weight: 0.3, sign: 1, meanIc: 0.22 }
      ],
      walkForward: { compositeIc: 0.18, ddIc: 0.12, holdoutPeriods: 2 }
    }
  })
};

const filingsConnector = {
  fetchPublicCommitments: async ({ query }) => ({
    ok: true,
    company: { name: "CoreWeave", ticker: "CRWV" },
    commitments: {
      aggregateCommittedSpendUsd: 90_000_000_000,
      twelveMonthCommittedSpendUsd: 7_000_000_000,
      liquidityUsd: 14_000_000_000,
      commitmentCoverageConservativeX: 2
    },
    filing: { form: "10-Q", filed: "2026-11-05" }
  }),
  listFilings: async () => ({ company: { name: "ANT", cik: 1 }, filings: [] })
};

const server = createFlowCreditServer({
  env: { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey },
  secEdgarConnector: secEdgar,
  filingsConnector,
  researchService
});
after(async () => {
  await server.drainLogs();
  await rm(runtime, { recursive: true, force: true });
});

const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
addFormats(ajv);
const validateOutput = ajv.compile(JSON.parse(readFileSync(new URL("../contracts/finch-chat-output.schema.json", import.meta.url), "utf8")));

const FULL_JSON = JSON.stringify({
  taskType: "inference", gpuModel: "h100-equivalent",
  periodStart: "2026-08-01", periodEnd: "2026-08-31",
  inputTokensM: 64, outputTokensM: 16, validRatePct: 94,
  gpuHours: 4200, revenueUsd: 100000, computeSpendUsd: 58000,
  repaymentRatePct: 96, overdue30Pct: 2, payingCustomers: 168, top5ConcentrationPct: 36,
  operatingHistoryDays: 720, dataCoveragePct: 100,
  monthlySeries: [
    { period: "2026-03", rawTokensM: 72, validRatePct: 92, revenueUsd: 94000, computeSpendUsd: 55000 },
    { period: "2026-04", rawTokensM: 75, validRatePct: 93, revenueUsd: 96000, computeSpendUsd: 56000 },
    { period: "2026-05", rawTokensM: 77, validRatePct: 93, revenueUsd: 97000, computeSpendUsd: 56500 },
    { period: "2026-06", rawTokensM: 79, validRatePct: 94, revenueUsd: 99000, computeSpendUsd: 57500 },
    { period: "2026-07", rawTokensM: 81, validRatePct: 94, revenueUsd: 101000, computeSpendUsd: 59000 },
    { period: "2026-08", rawTokensM: 80, validRatePct: 94, revenueUsd: 100000, computeSpendUsd: 58000 }
  ],
  R: [64, 65, 63, 67, 68, 66, 70, 71],
  C: [62, 63, 62, 65, 66, 65, 68, 69]
});

function request(prompt, { session } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const body = JSON.stringify({ content: [{ type: "text", text: prompt }] });
    const req = Object.assign(Readable.from([Buffer.from(body)]), {
      url: "/api/v1/finch", method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + apiKey,
        ...(session ? { "x-flowcredit-session": session } : {})
      }
    });
    const res = new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done(); } });
    res.setHeader = () => {};
    res.writeHead = status => { res.statusCode = status; res.headersSent = true; return res; };
    res.on("error", reject);
    res.on("finish", () => {
      try { resolve({ status: res.statusCode, envelope: JSON.parse(Buffer.concat(chunks).toString()) }); }
      catch (error) { reject(error); }
    });
    server.emit("request", req, res);
  });
}

test("public-company intent routes to SEC facts instead of a greeting", async () => {
  const { status, envelope } = await request("帮我查一下 CoreWeave 的收入");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.status, "tool-result");
  assert.equal(envelope.data.tool, "lookup_public_company");
  assert.match(envelope.data.answer, /CoreWeave/);
  assert.match(envelope.data.answer, /Revenue/);
  assert.match(envelope.data.answer, /10-Q/);
});

test("public-company intent without a company asks for one", async () => {
  const { status, envelope } = await request("查一下这家上市公司的收入");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "lookup_public_company");
  assert.match(envelope.data.answer, /公司名称或股票代码/);
});

test("company-only assessment discovers SEC data and asks only for residual operating fields", async () => {
  const session = "company-discovery-" + Date.now();
  const { status, envelope } = await request("评估 CoreWeave", { session });
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.status, "tool-result");
  assert.equal(envelope.data.tool, "assess_public_company");
  assert.match(envelope.data.answer, /自动发现/);
  assert.match(envelope.data.answer, /CoreWeave/);
  assert.match(envelope.data.answer, /月均收入/);
  assert.match(envelope.data.answer, /还差 3 项经营数据/);
  assert.match(envelope.data.answer, /GPU 小时|输入 token|回款率/);

  const followUp = await request("还缺哪些数据？", { session });
  assert.equal(followUp.status, 200);
  assert.equal(validateOutput(followUp.envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(followUp.envelope.data.status, "insufficient-evidence", "the partial SEC draft is carried into the follow-up");
  assert.ok((followUp.envelope.data.missingInputs || []).length > 0);
  assert.match(followUp.envelope.data.answer, /缺|补充|偿付|回款|GPU|token/);
});

test("company discovery does not override user-supplied operating data", async () => {
  const { status, envelope } = await request("评估 CoreWeave，月收入 100000 美元，回款率 96%，付费客户 168 家");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.notEqual(envelope.data.tool, "assess_public_company");
  assert.match(envelope.data.answer, /初步风险评估|输入数据/);
});

test("company-only assessment with an unknown company asks for a ticker, not the full intake", async () => {
  const { status, envelope } = await request("评估 NoSuchCompany");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "assess_public_company");
  assert.match(envelope.data.answer, /没有查到/);
  assert.match(envelope.data.answer, /公司全名或股票代码/);
  assert.doesNotMatch(envelope.data.answer, /完整模板|19 个字段/);
});

test("deep-dive workflow composes commitments and governance in the chat path", async () => {
  const { status, envelope } = await request("深挖 CoreWeave");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "public-company-deep-dive");
  assert.match(envelope.data.answer, /CoreWeave/);
  assert.match(envelope.data.answer, /算力\/租赁承诺/);
  assert.match(envelope.data.answer, /治理/);
});

test("quant-research workflow runs the full research chain in the chat path", async () => {
  const { status, envelope } = await request("跑一下量化研究");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "quant-research");
  assert.match(envelope.data.answer, /量化研究裁决/);
  assert.match(envelope.data.answer, /因子诊断/);
  assert.match(envelope.data.answer, /评分模型草案/);
  assert.match(envelope.data.answer, /历史回放/);
  assert.match(envelope.data.answer, /校准表/);
});

test("data-health workflow reports coverage gaps in the chat path", async () => {
  const { status, envelope } = await request("检查研究面板的数据覆盖");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "data-health");
  assert.match(envelope.data.answer, /数据健康检查/);
  assert.match(envelope.data.answer, /DD 覆盖/);
});

test("a session remembers the public company for follow-up questions", async () => {
  const session = "company-context-" + Date.now();
  const first = await request("帮我查一下 CoreWeave 的收入", { session });
  assert.equal(first.status, 200);
  assert.equal(first.envelope.data.tool, "lookup_public_company");
  assert.match(first.envelope.data.answer, /Revenue/);

  const second = await request("那它的现金呢？", { session });
  assert.equal(second.status, 200);
  assert.equal(validateOutput(second.envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(second.envelope.data.tool, "lookup_public_company");
  assert.match(second.envelope.data.answer, /Cash/);
  assert.match(second.envelope.data.answer, /CoreWeave/);

  const noSession = await request("那它的现金呢？");
  assert.equal(noSession.status, 200);
  assert.equal(noSession.envelope.data.status, "small-talk");
});

test("what-if uses the carried draft and returns a deterministic delta", async () => {
  const session = "what-if-session-" + Date.now();
  const seed = await request(FULL_JSON, { session });
  assert.equal(seed.status, 200);
  assert.equal(seed.envelope.data.CCI, 929);

  const { status, envelope } = await request("如果回款率降到 85% 会怎样？", { session });
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "what_if");
  assert.match(envelope.data.answer, /敏感性/);
  assert.match(envelope.data.answer, /CCI: 929 → \d+/);
  assert.match(envelope.data.answer, /确定性引擎重算/);
});

test("what-if without a draft asks for operating data first", async () => {
  const { status, envelope } = await request("如果回款率降到 85% 会怎样？");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "what_if");
  assert.match(envelope.data.answer, /先给本期经营数据/);
});

test("replay intent builds a panel and reports the confusion statistics", async () => {
  const { status, envelope } = await request("回放一下历史表现");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "replay_report");
  assert.match(envelope.data.answer, /历史回放/);
  assert.match(envelope.data.answer, /召回/);
  assert.match(envelope.data.answer, /市场代理/);
});

test("calibration intent builds a panel and reports the descriptive table", async () => {
  const { status, envelope } = await request("校准一下评分和结果");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "calibration_report");
  assert.match(envelope.data.answer, /校准表/);
  assert.match(envelope.data.answer, /基准事件率/);
  assert.match(envelope.data.answer, /insufficient positives/);
});

test("commitments intent routes to the filing-text extraction", async () => {
  const { status, envelope } = await request("CoreWeave 承诺了多少算力");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "fetch_public_commitments");
  assert.match(envelope.data.answer, /CoreWeave/);
  assert.match(envelope.data.answer, /\$90\.00B/);
  assert.match(envelope.data.answer, /documented/);
});

test("predictions intent routes to the frozen ledger referee", async () => {
  const { status, envelope } = await request("我们写的预测判分了吗");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "check_predictions");
  assert.match(envelope.data.answer, /预测裁判/);
  assert.match(envelope.data.answer, /PASS|FAIL|PENDING|不可验证/);
});

test("knowledge intent routes to the compute graph", async () => {
  const { status, envelope } = await request("算力是什么");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "query_compute_knowledge");
  assert.match(envelope.data.answer, /算力|概念/);
});

test("factor research intent builds a panel and reports IC", async () => {
  const { status, envelope } = await request("跑一下 IC 分析");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "factor_report");
  assert.match(envelope.data.answer, /因子报告/);
  assert.match(envelope.data.answer, /grossMarginPct/);
});

test("scoring-model intent returns a research draft with weights", async () => {
  const { status, envelope } = await request("拟合一个评分模型");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.tool, "build_scoring_model");
  assert.match(envelope.data.answer, /评分模型草案/);
  assert.match(envelope.data.answer, /权重/);
  assert.match(envelope.data.answer, /不接入评估引擎/);
});