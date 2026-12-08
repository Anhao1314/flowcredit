/*
 * reform-01.test.js — REFORM 01 acceptance: evidence fidelity, cross-entry identity,
 * truthful flags, gateway principal isolation, and reachable operating research.
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 不写死指纹常量来制造一致性；只断言同一语义输入在不同入口得到相同身份。
 *   2. 不声称真实模型或 Finch 已验证；本文件全部是离线确定性证据。
 *   3. 不削弱 fail-closed：任何不一致都应让测试失败，而不是放宽断言。
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import test, { after } from "node:test";

import { extractNaturalLanguageDraft } from "../src/nl-draft-v01.js";
import { createRiskToolRegistry, assessDraftPure } from "../src/risk-tools.js";
import { routeFinchIntent } from "../src/finch-intents.js";

const runtime = await mkdtemp(join(tmpdir(), "flowcredit-reform-"));
process.env.NODE_ENV = "test";
process.env.FC_RUNTIME_ROOT = runtime;
const { createFlowCreditServer } = await import("../src/server.js");

const apiKey = "reform-fixture-key-0123456789";
const aliceToken = "alice-token-0123456789abcdef";
const bobToken = "bob-token-0123456789abcdef";
const fixture = JSON.parse(readFileSync(new URL("../contracts/finch-test-input.json", import.meta.url), "utf8"));
const draft = fixture.draft;

const server = createFlowCreditServer({
  env: {
    AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey,
    FC_GATEWAY_API_KEYS: JSON.stringify({ alice: aliceToken, bob: bobToken }),
    FC_RESEARCH_HISTORY_DIR: join(runtime, "research")
  },
  secEdgarConnector: {
    lookupPublicCompany: async () => ({
      ok: true,
      company: { name: "Synthetic Compute", ticker: "SYN", cik: 1 },
      facts: [{
        field: "revenueUsd", label: "Revenue", value: 100_000, unit: "USD",
        periodEnd: draft.periodEnd, filed: "2026-09-15", form: "10-Q"
      }]
    })
  },
  riskAgentClient: { configured: () => false, model: "unconfigured-model", chat: async () => { throw new Error("offline"); }, chatStream: async () => { throw new Error("offline"); } }
});
after(async () => {
  await server.drainLogs();
  await rm(runtime, { recursive: true, force: true });
});

function request(path, body, { token = apiKey, method = "POST" } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), {
      url: path, method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: "Bearer " + token } : {})
      }
    });
    const res = new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done(); } });
    res.setHeader = () => {};
    res.writeHead = status => { res.statusCode = status; res.headersSent = true; return res; };
    res.on("error", reject);
    res.on("finish", () => {
      const text = Buffer.concat(chunks).toString();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = null; }
      resolve({ status: res.statusCode, body: json, text });
    });
    server.emit("request", req, res);
  });
}

test("the same canonical draft yields one identity across assess, composer and workflow", async () => {
  const assess = (await request("/api/v1/assess", { draft })).body.data;
  const composer = (await request("/api/v1/finch", { content: [{ type: "text", text: JSON.stringify(draft) }] })).body.data;
  const workflow = (await request("/api/v1/workflows/full-credit-assessment", { draft })).body.data.assessment;
  for (const [name, data] of [["composer", composer], ["workflow", workflow]]) {
    assert.equal(data.inputFingerprint, assess.inputFingerprint, `${name} inputFingerprint drifted`);
    assert.equal(data.assessmentFingerprint, assess.assessmentFingerprint, `${name} assessmentFingerprint drifted`);
    assert.equal(data.decisionStatus, assess.decisionStatus, `${name} decisionStatus drifted`);
    assert.equal(data.TAI, assess.TAI, `${name} TAI drifted`);
    assert.equal(data.CCI, assess.CCI, `${name} CCI drifted`);
    assert.equal(data.riskGrade, assess.riskGrade, `${name} grade drifted`);
  }
});

test("JSON input preserves evidence, capital structure and integrity events", () => {
  const source = {
    ...draft,
    totalDebtUsd: 47_510_000_000,
    cashAndCashEquivalentsUsd: 4_122_000_000,
    interestExpenseUsd: 256_330_000,
    integrityEvents: [{ type: "self-dealing", status: "unconfirmed" }]
  };
  const parsed = extractNaturalLanguageDraft(JSON.stringify(source)).draft;
  for (const field of ["evidence", "integrityEvents", "totalDebtUsd", "cashAndCashEquivalentsUsd", "interestExpenseUsd", "tokenBucketsM"]) {
    assert.ok(parsed[field] !== undefined, `JSON mode dropped ${field}`);
  }
  assert.equal(parsed.evidence.length, draft.evidence.length);
});

test("percentage growth never becomes a monetary revenue amount", () => {
  const parsed = extractNaturalLanguageDraft("这家公司收入增长 30% 但经营现金流恶化，信用风险怎么判断？");
  assert.equal(parsed.draft.revenueUsd, undefined);
  assert.equal(extractNaturalLanguageDraft("收入 30 美元").draft.revenueUsd, 30);
  assert.equal(extractNaturalLanguageDraft("回款率 96%").draft.repaymentRatePct, 96);
});

test("an incomplete draft never fabricates a score or authority", () => {
  const partial = assessDraftPure({ label: "Empty", periodStart: "2026-09-01", periodEnd: "2026-09-30" }, { connectors: null });
  assert.equal(partial.ok, true);
  assert.equal(partial.payload.TAI, null, "no TAI may be fabricated");
  assert.equal(partial.payload.CCI, null, "no CCI may be fabricated");
  assert.equal(partial.payload.riskGrade, null, "no grade may be fabricated");
  assert.equal(partial.payload.decisionStatus, "insufficient-evidence");
});

test("modelUsed is false when the model is not configured", async () => {
  const composer = (await request("/api/v1/finch", { content: [{ type: "text", text: "你好" }] })).body.data;
  assert.equal(composer.modelUsed, false);
  assert.equal(composer.model, undefined);
  assert.equal(composer.status, "small-talk", "small talk must not be projected as a tool result");

  const gateway = (await request("/api/v1/gateway", { prompt: "你好", modelConsent: true }, { token: aliceToken })).body.data;
  assert.equal(gateway.modelUsed, false);
  assert.equal(gateway.harnessStatus, "unconfigured");
});

test("governance, HKEX and short company lookups are reachable without a model", async () => {
  const governance = (await request("/api/v1/finch", { content: [{ type: "text", text: "Synthetic Compute 管理层变动" }] })).body.data;
  assert.equal(governance.tool, "query_governance_events");
  const hkex = await routeFinchIntent("查一下 MiniMax 的港股公告", {
    tools: { execute: async (name) => ({ ok: true, discovery: { stocks: [] }, announcements: [], tool: name }) },
    research: null
  });
  assert.equal(hkex.tool, "query_hkex_filings");
  const shortLookup = (await request("/api/v1/finch", { content: [{ type: "text", text: "查 Synthetic Compute" }] })).body.data;
  assert.equal(shortLookup.tool, "lookup_public_company");
  assert.match(shortLookup.answer, /Revenue/);
});

test("missing-data questions without a draft get a field prompt, not a greeting", async () => {
  const data = (await request("/api/v1/finch", { content: [{ type: "text", text: "还缺哪些数据？" }] })).body.data;
  assert.equal(data.status, "tool-result");
  assert.notEqual(data.status, "small-talk");
  assert.match(data.answer, /公司名称|报告期/);
});

test("operating research is reachable through the deterministic router", async () => {
  const data = (await request("/api/v1/finch", {
    content: [{ type: "text", text: "查 Synthetic Compute 2026-09-30 的收入质量与回款风险；只使用公开事实。" }]
  })).body.data;
  assert.equal(data.tool, "study_business_question");
  assert.match(data.answer, /可用证据|经营解释/);
});

test("gateway requires a principal and never grants legacy access to the shared key", async () => {
  const shared = await request("/api/v1/gateway", { prompt: "你好" }, { token: apiKey });
  assert.equal(shared.status, 403);
  assert.equal(shared.body.error.code, "GATEWAY_PRINCIPAL_REQUIRED");
  const anonymous = await request("/api/v1/gateway", { prompt: "你好" }, { token: null });
  assert.equal(anonymous.status, 403);
});

test("two principals with the same external session cannot share research identity", async () => {
  const session = "same-external-session";
  const alice = (await request("/api/v1/gateway",
    { prompt: "查 Synthetic Compute 2026-09-30 的收入质量；只使用公开事实。", modelConsent: false, sessionId: session },
    { token: aliceToken })).body.data;
  const bob = (await request("/api/v1/gateway",
    { prompt: "查 Synthetic Compute 2026-09-30 的收入质量；只使用公开事实。", modelConsent: false, sessionId: session },
    { token: bobToken })).body.data;
  const aliceResearch = alice.toolCalls?.[0]?.result?.researchId;
  const bobResearch = bob.toolCalls?.[0]?.result?.researchId;
  assert.ok(aliceResearch, "alice research identity missing");
  assert.ok(bobResearch, "bob research identity missing");
  assert.notEqual(aliceResearch, bobResearch, "principals must not share research identity");
});

test("legacy /chat redirects instead of serving an unusable authenticated page", async () => {
  const response = await request("/chat", undefined, { token: null, method: "GET" });
  assert.equal(response.status, 302);
});

test("the workspace still exposes the research panel without the legacy chat page", async () => {
  const workflows = (await request("/api/v1/workflows", undefined, { token: null, method: "GET" })).body.data;
  assert.equal(workflows.workflows.length, 6);
});
test("a gateway principal cannot read or write another principal's research record", async () => {
  const alice = (await request("/api/v1/gateway",
    { prompt: "查 Synthetic Compute 2026-09-30 的收入质量；只使用公开事实。", modelConsent: false, sessionId: "ns-alice" },
    { token: aliceToken })).body.data;
  const researchId = alice.toolCalls?.[0]?.result?.researchId;
  assert.ok(researchId, "alice research id missing");
  const ownRead = await request("/api/v1/research/" + researchId, undefined, { token: aliceToken, method: "GET" });
  assert.equal(ownRead.status, 200, "alice can read her own record");
  const foreignRead = await request("/api/v1/research/" + researchId, undefined, { token: bobToken, method: "GET" });
  assert.equal(foreignRead.status, 404, "bob must not read alice's record");
  const foreignWrite = await request("/api/v1/research",
    { company: "Synthetic Compute", period: "2026-09-30", question: "收入质量", researchId, expectedRevision: 1, modelConsent: false },
    { token: bobToken });
  assert.equal(foreignWrite.status, 404, "bob must not append to alice's record");
});

test("pre-flight budgets reject an oversized request before any tool runs", async () => {
  const { createRiskAssistant, MAX_INTERNAL_WORK_RISK } = await import("../src/harness/risk-agent.js");
  let executed = 0;
  let turn = 0;
  const client = {
    configured: () => true, model: "scripted",
    async chat() {
      return turn++ === 0
        ? { message: { tool_calls: Array.from({ length: 10 }, (_, index) => ({ id: "c" + index, function: { name: "run_quant_research", arguments: '{"periods":24}' } })) } }
        : { message: { content: "done" } };
    },
    async chatStream() { throw new Error("not used"); }
  };
  const registry = { schemas: [], get: name => ({ name, execute: async () => { executed += 1; return { ok: true }; } }) };
  const assistant = createRiskAssistant({ client, registry, audit: { nowMs: () => 1, write() {} }, deterministicChat: async () => ({ status: 200, body: { answer: "fallback" } }) });
  const result = await assistant.askRisk({ prompt: "跑十个量化研究", modelConsent: true });
  assert.equal(result.code, "INTERNAL_WORK_BUDGET_EXCEEDED");
  assert.equal(executed, 0, "an over-budget batch must not run any tool");
  assert.ok(MAX_INTERNAL_WORK_RISK > 0);
});

test("a tool call cannot vouch for numbers the tool never returned", async () => {
  const { createRiskAssistant } = await import("../src/harness/risk-agent.js");
  const call = { id: "c1", function: { name: "lookup_public_company", arguments: "{}" } };
  let turn = 0;
  const client = { configured: () => true, model: "scripted", async chat() { return turn++ === 0 ? { message: { tool_calls: [call] } } : { message: { content: "收入 100 亿美元，利润 20 亿美元。" } }; }, async chatStream() { throw new Error("not used"); } };
  const registry = { schemas: [], get: () => ({ name: "lookup_public_company", execute: async () => ({ ok: true, facts: [{ field: "revenueUsd", value: 1_000_000_000, unit: "USD" }], company: { name: "CoreWeave" } }) }) };
  const assistant = createRiskAssistant({ client, registry, audit: { nowMs: () => 1, write() {} }, deterministicChat: async () => ({ status: 200, body: { answer: "fallback" } }) });
  const result = await assistant.askRisk({ prompt: "CoreWeave 2026Q3 的收入和利润是多少？", modelConsent: true });
  assert.equal(result.authority, "model-explanation-only", "unsupported numbers must not keep tool-backed authority");
  assert.ok(result.claimWarnings?.length, "unsupported numbers are disclosed");
});
