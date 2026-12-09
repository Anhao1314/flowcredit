import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createAssessmentCases } from "../src/assessment-cases.js";
import { SessionStore } from "../src/session-store.js";
import { createConnectorRegistry } from "../src/connectors/contract.js";
import { createCsvConnector } from "../src/connectors/csv.js";
import { HarnessBrain } from "../src/llm/annotation-brain.js";
import { createAssessmentService } from "../src/assessment-service.js";
import { createChatPipeline } from "../src/chat-pipeline.js";
import { createRiskToolRegistry } from "../src/risk-tools.js";
import { createRiskAssistant, MAX_STEPS_RISK, SYSTEM_PROMPT_RISK } from "../src/risk-assistant.js";
import { getPresetV021 } from "../src/presets.js";

const connectors = createConnectorRegistry([createCsvConnector()]);

const HEALTHY_CSV_NOTE = "synthetic fixture";

function buildPipeline(cases) {
  const sessions = new SessionStore();
  const service = createAssessmentService({ brain: new HarnessBrain({}), connectors, sessions, invocationTimeoutMs: 30_000 });
  const pipeline = createChatPipeline({
    cases, invocationTimeoutMs: 30_000,
    assess: (body, requestId) => service.assess(body, requestId)
  });
  return { sessions, pipeline };
}

/** Scripted model client: each entry is one model turn (tool_calls, content, delta or throw). */
function createScriptedClient(scenarios, { configured = true } = {}) {
  let index = 0;
  const calls = [];
  function nextTurn() {
    const step = scenarios[Math.min(index, scenarios.length - 1)];
    index += 1;
    return step;
  }
  const client = {
    calls,
    chat: async ({ messages, tools }) => {
      calls.push({ messages: messages.map(m => ({ role: m.role, content: m.content ?? null, tool_calls: m.tool_calls ?? null })), toolCount: tools.length });
      const step = nextTurn();
      if (step.throw) throw step.throw;
      return { message: step.message, usage: step.usage ?? { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }, finishReason: step.finishReason ?? null };
    },
    chatStream: async ({ messages, tools, onDelta, onThinking }) => {
      calls.push({ messages: messages.map(m => ({ role: m.role, content: m.content ?? null })), toolCount: tools.length });
      const step = nextTurn();
      if (step.thinking && onThinking) onThinking(step.thinking);
      if (step.delta) onDelta(step.delta);
      if (step.throw) throw step.throw;
      return { message: step.message, usage: step.usage ?? { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }, finishReason: step.finishReason ?? null, reasoning: step.thinking ?? "" };
    },
    model: "scripted-model",
    baseUrl: "scripted://local",
    configured: () => configured
  };
  return client;
}

function createMemoryAudit() {
  const events = [];
  return { events, nowMs: () => Date.now(), write(event) { events.push(event); return true; } };
}

function buildAssistant(scenarios, { configured = true, secEdgar = null, cases = createAssessmentCases(), knowledgePack = null } = {}) {
  const { sessions, pipeline } = buildPipeline(cases);
  const audit = createMemoryAudit();
  const client = createScriptedClient(scenarios, { configured });
  const assistant = createRiskAssistant({
    client, cases,
    registry: createRiskToolRegistry({ connectors, secEdgar }),
    audit,
    deterministicChat: ({ prompt, sessionId, requestId, signal }) =>
      pipeline.buildChatPayload({ prompt, ...(sessionId ? { sessionId } : {}) }, requestId, { signal }),
    ...(knowledgePack ? { knowledgePack } : {})
  });
  return { assistant, client, audit, sessions, pipeline };
}

const OFFICIAL_CN = "请帮我评估一家 AI 推理服务商的交易对手风险。这家公司主要使用 H100 GPU，最近一个月 GPU 使用量约 4200 小时，月收入约 10 万美元，算力支出约 5.8 万美元。历史还款率约 96%，30 天以上逾期率约 2%，目前有 168 个付费客户，前 5 大客户贡献约 36% 的收入。";

test("consent gate: without modelConsent the deterministic pipeline answers and emits tool cards", async () => {
  const { assistant, audit } = buildAssistant([]);
  const result = await assistant.askRisk({ prompt: OFFICIAL_CN, modelConsent: false });
  assert.equal(result.ok, true);
  assert.equal(result.harnessStatus, "not-requested");
  assert.equal(result.authority, "deterministic-tools");
  assert.match(result.answer, /初步风险评估/);
  assert.deepEqual(result.toolCalls.map(call => call.name), ["extract_from_text", "assess_draft"]);
  assert.equal(result.toolCalls[1].result.TAI, null, "nine fields alone cannot compute TAI");
  assert.equal(result.citations.length, 1, "the pipeline assessment carries its own fingerprint");
  assert.match(result.citations[0].assessmentFingerprint, /^sha256:[0-9a-f]{64}$/);
  assert.equal(audit.events.length, 1);
  assert.equal(audit.events[0].harnessStatus, "not-requested");
});

test("consent gate: the deterministic answer equals the /api/v1/chat answer", async () => {
  const { assistant, pipeline } = buildAssistant([]);
  const agentResult = await assistant.askRisk({ prompt: OFFICIAL_CN, modelConsent: false });
  const chat = await pipeline.buildChatPayload({ prompt: OFFICIAL_CN }, "fc-equal000000001");
  assert.equal(agentResult.answer, chat.body.answer);
});

test("unconfigured client degrades to the deterministic pipeline without touching the transport", async () => {
  const { assistant, client } = buildAssistant([], { configured: false });
  const result = await assistant.askRisk({ prompt: OFFICIAL_CN, modelConsent: true });
  assert.equal(result.harnessStatus, "unconfigured");
  assert.equal(result.code, "HARNESS_UNCONFIGURED");
  assert.equal(result.authority, "deterministic-tools");
  assert.equal(client.calls.length, 0);
});

test("agent loop: scripted model runs assess_draft then explains; citations carry the fingerprint", async () => {
  const toolCallTurn = {
    message: { tool_calls: [{ id: "c1", function: { name: "assess_draft", arguments: JSON.stringify({ draft: getPresetV021("healthy") }) } }] }
  };
  const finalTurn = { message: { content: "The healthy fixture assesses to Grade A with TAI 93.8 and CCI 929." } };
  const { assistant } = buildAssistant([toolCallTurn, finalTurn]);
  const result = await assistant.askRisk({ prompt: "评估这个 healthy 示例", modelConsent: true, sessionId: "sess-loop-1" });
  assert.equal(result.ok, true);
  assert.equal(result.harnessStatus, "ok");
  assert.equal(result.steps, 1, "steps counts tool rounds; the final answer closes the loop");
  assert.equal(result.toolCalls[0].name, "assess_draft");
  assert.equal(result.toolCalls[0].result.authoritative.CCI, 929);
  assert.equal(result.citations.length, 1);
  assert.match(result.citations[0].assessmentFingerprint, /^sha256:[0-9a-f]{64}$/);
  assert.equal(result.citations[0].tool, "assess_draft");
  assert.match(result.answer, /Risk Grade：A/);
});

test("session memory: the follow-up prompt includes prior turns, never tool payloads", async () => {
  const first = [
    { message: { tool_calls: [{ id: "c1", function: { name: "assess_draft", arguments: JSON.stringify({ draft: getPresetV021("healthy") }) } }] } },
    { message: { content: "Grade A answer" } }
  ];
  const second = [{ message: { content: "Follow-up answer" } }];
  const { assistant, client } = buildAssistant([...first, ...second]);
  await assistant.askRisk({ prompt: "评估 healthy 示例", modelConsent: true, sessionId: "sess-mem-1" });
  const before = client.calls.length;
  await assistant.askRisk({ prompt: "换个角度再解释一次", modelConsent: true, sessionId: "sess-mem-1" });
  const messages = client.calls[before].messages;
  assert.equal(messages[0].role, "system");
  assert.ok(messages.some(message => message.role === "assistant" && /Risk Grade：A/.test(message.content)));
  assert.ok(!messages.some(message => JSON.stringify(message).includes("assessmentFingerprint")), "tool payloads never enter memory");
});

test("unknown tool is refused and the loop continues to a final answer", async () => {
  const scenarios = [
    { message: { tool_calls: [{ id: "c1", function: { name: "place_order", arguments: "{}" } }] } },
    { message: { content: "I cannot do that; only deterministic tools are available." } }
  ];
  const { assistant } = buildAssistant(scenarios);
  const result = await assistant.askRisk({ prompt: "帮我下单", modelConsent: true });
  assert.equal(result.ok, true);
  assert.equal(result.toolCalls[0].ok, false);
  assert.equal(result.toolCalls[0].error.code, "TOOL_NOT_IN_REGISTRY");
  assert.match(result.answer, /only deterministic tools/);
});

test("model failure degrades to the deterministic pipeline answer with partial tool trail", async () => {
  const boom = Object.assign(new Error("upstream 500"), { code: "MODEL_HTTP_ERROR" });
  const toolCallTurn = {
    message: { tool_calls: [{ id: "c1", function: { name: "extract_from_text", arguments: JSON.stringify({ text: "月收入 100000 美元" }) } }] }
  };
  const { assistant } = buildAssistant([toolCallTurn, { throw: boom }, { throw: boom }]);
  const result = await assistant.askRisk({ prompt: OFFICIAL_CN, modelConsent: true });
  assert.equal(result.ok, true);
  assert.equal(result.harnessStatus, "unavailable");
  assert.equal(result.code, "MODEL_HTTP_ERROR");
  assert.equal(result.toolCalls[0].name, "extract_from_text");
  assert.equal(result.toolCalls[1].name, "extract_from_text", "deterministic fallback appends the pipeline trail");
  assert.equal(result.toolCalls[1].result.matchedFields.length, 9);
});

test("empty model answer degrades to the deterministic pipeline", async () => {
  const { assistant } = buildAssistant([{ message: { content: "   " } }]);
  const result = await assistant.askRisk({ prompt: OFFICIAL_CN, modelConsent: true });
  assert.equal(result.harnessStatus, "unavailable");
  assert.equal(result.code, "MODEL_EMPTY_ANSWER");
  assert.match(result.answer, /初步风险评估/);
});

test("max steps truncation falls back after the frozen budget", async () => {
  const toolCallTurn = {
    message: { tool_calls: [{ id: "c", function: { name: "validate_draft", arguments: JSON.stringify({ draft: {} }) } }] }
  };
  const scenarios = Array.from({ length: MAX_STEPS_RISK + 1 }, () => toolCallTurn);
  const { assistant } = buildAssistant(scenarios);
  const result = await assistant.askRisk({ prompt: "反复校验", modelConsent: true });
  assert.equal(result.harnessStatus, "max-steps-reached");
  assert.equal(result.code, "MAX_STEPS_EXCEEDED");
  assert.equal(result.toolCalls.filter(call => call.name === "validate_draft").length, MAX_STEPS_RISK);
});

test("what_if reaches the loop and changes the numbers via the tool only", async () => {
  const scenarios = [
    { message: { tool_calls: [{ id: "c1", function: { name: "what_if", arguments: JSON.stringify({ draft: getPresetV021("healthy"), overrides: { repaymentRatePct: 90 } }) } }] } },
    { message: { content: "After the change, CCI is 914 instead of 929." } }
  ];
  const { assistant } = buildAssistant(scenarios);
  const result = await assistant.askRisk({ prompt: "如果回款率降到 90% 会怎样？", modelConsent: true });
  assert.equal(result.toolCalls[0].result.baseline.CCI, 929);
  assert.equal(result.toolCalls[0].result.after.CCI, 914);
  assert.equal(result.citations.length, 1);
});

test("assess_prompt args.text is overridden with the raw user prompt (echo fidelity is not trusted)", async () => {
  const fullPrompt = JSON.stringify({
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
  const scenarios = [
    { message: { tool_calls: [{ id: "c1", function: { name: "assess_prompt", arguments: JSON.stringify({ text: '{"taskType":"inference"}' }) } }] } },
    { message: { content: "Assessment complete." } }
  ];
  const { assistant } = buildAssistant(scenarios);
  const result = await assistant.askRisk({ prompt: fullPrompt, modelConsent: true });
  const assess = result.toolCalls[0].result;
  assert.equal(assess.assessed, true);
  assert.equal(assess.matchedFields.length, 19, "server injected the FULL raw prompt; R/C arrays survive");
  assert.equal(assess.authoritative.CCI, 929);
  assert.equal(assess.authoritative.riskGrade, "A");
});

test("replay determinism: identical prompt + transport gives identical fingerprints and answer", async () => {
  function run() {
    const toolCallTurn = {
      message: { tool_calls: [{ id: "c1", function: { name: "assess_draft", arguments: JSON.stringify({ draft: getPresetV021("healthy") }) } }] }
    };
    const finalTurn = { message: { content: "Deterministic explanation" } };
    const { assistant } = buildAssistant([toolCallTurn, finalTurn]);
    return assistant.askRisk({ prompt: "评估 healthy", modelConsent: true });
  }
  const first = await run();
  const second = await run();
  assert.equal(first.answer, second.answer);
  assert.equal(first.citations[0].assessmentFingerprint, second.citations[0].assessmentFingerprint);
});

test("stream path emits delta/tool/done with identical authority semantics", async () => {
  const scenarios = [
    { delta: "Let me assess the fixture.", message: { tool_calls: [{ id: "c1", function: { name: "assess_draft", arguments: JSON.stringify({ draft: getPresetV021("healthy") }) } }] } },
    { message: { content: "Grade A" } }
  ];
  const { assistant } = buildAssistant(scenarios);
  const events = [];
  const result = await assistant.askRiskStream({ prompt: "评估 healthy", modelConsent: true, sessionId: "sess-stream-1", onEvent: event => events.push(event) });
  assert.deepEqual(events.map(event => event.type), ["thinking", "toolStart", "thinking", "thinking", "thinking", "tool", "done"], "toolStart precedes tool for live rendering; research notes follow the tool result");
  const researchEvents = events.filter(event => event.type === "thinking" && event.source === "research");
  assert.equal(researchEvents.length, 3, "assessment emits three research notes");
  assert.ok(researchEvents.every(event => event.text.startsWith("研究底稿｜")), "research notes are provenance-labeled");
  assert.equal(events.find(e => e.type === "toolStart").name, "assess_draft");
  assert.ok(events.find(e => e.type === "toolStart").argsPreview.includes("healthy"));
  assert.equal(events[0].text.startsWith("[route] modelConsent=true"), true, "the deterministic route is disclosed first");
  assert.equal(events.at(-1).result.ok, true);
  assert.equal(result.toolCalls[0].result.authoritative.CCI, 929);
});

test("system prompt keeps the engineered routing, boundary and language rules", () => {
  for (const directive of [
    "DATA DISCOVERY — fetch before asking",
    "PUBLIC vs OPERATOR",
    "call lookup_public_company FIRST with the name or ticker",
    "call assess_public_company (SEC facts → capital-structure overlay)",
    "call build_research_panel, then factor_report",
    "then build_scoring_model with that panelId",
    "never claim the weights are live",
    "RESEARCH OUTPUT stays compact",
        "下一步补充（最多 3 项）",
    "copy-paste example in the user's language","call assess_prompt ONCE with the raw user text",
    "Never pre-extract or pre-validate first",
    "never retype arrays or figures from memory",
    "validate_draft alone; do not run an assessment",
    "Never output PD, expected loss, credit limit or approval decisions",
    "If it contains ANY Chinese characters, reply in Chinese",
    "Pure-JSON input defaults to Chinese"
  ]) {
    assert.ok(SYSTEM_PROMPT_RISK.includes(directive), `system prompt lost directive: ${directive}`);
  }
});

test("invalid prompt is rejected before any gate", async () => {
  const { assistant, client } = buildAssistant([]);
  const result = await assistant.askRisk({ prompt: "   ", modelConsent: true });
  assert.equal(result.ok, false);
  assert.equal(result.code, "INVALID_PROMPT");
  assert.equal(client.calls.length, 0);
});

test("finish_reason=length marks the answer as truncated with a visible note", async () => {
  const { assistant } = buildAssistant([
    { message: { role: "assistant", content: "半句结论（模型输出达到上限" }, finishReason: "length" }
  ]);
  const result = await assistant.askRisk({ prompt: "解释一下算力券", modelConsent: true });
  assert.equal(result.truncated, true);
  assert.match(result.answer, /已截断/);
  assert.match(result.answer, /半句结论/);
});

test("reasoning_content streams as thinking events and attaches to the result", async () => {
  const { assistant } = buildAssistant([
    { thinking: "先看杠杆与覆盖，再看集中度", message: { role: "assistant", content: "结论：观察。" }, finishReason: "stop" }
  ]);
  const events = [];
  const result = await assistant.askRiskStream({ prompt: OFFICIAL_CN, modelConsent: true, onEvent: e => events.push(e) });
  assert.match(result.reasoning, /\[route\] modelConsent=true/);
  assert.match(result.reasoning, /先看杠杆与覆盖，再看集中度/);
  assert.ok(events.some(e => e.type === "thinking" && e.text === "先看杠杆与覆盖，再看集中度"));
  assert.equal(events.filter(e => e.type === "done").length, 1);
  assert.equal(events[0].type, "thinking", "thinking precedes the answer stream");
});

test("async lookup_public_company tool runs inside the loop and its facts reach the answer", async () => {
  const secEdgar = {
    lookupPublicCompany: async ({ query }) => ({
      ok: true,
      company: { name: "CoreWeave, Inc.", ticker: "CRWV", cik: 1769628 },
      facts: [{ field: "revenueUsd", label: "Revenue", value: 3661000000, unit: "USD", periodEnd: "2026-09-30", form: "10-Q", filed: "2026-11-05", sourceUrl: "https://data.sec.gov/x" }],
      missing: ["Gross profit"],
      sources: [{ url: "https://data.sec.gov/x", retrievedAt: "2026-11-18T00:00:00.000Z", sha256: "a".repeat(64) }],
      note: "documented"
    })
  };
  const { assistant, client } = buildAssistant([
    { message: { role: "assistant", content: null, tool_calls: [{ id: "call-1", type: "function", function: { name: "lookup_public_company", arguments: '{"query":"CRWV"}' } }] } },
    { message: { role: "assistant", content: "SEC 10-Q：季度收入 36.61 亿美元（2026-09-30 申报）。" }, finishReason: "stop" }
  ], { secEdgar });
  const result = await assistant.askRisk({ prompt: "CoreWeave 的公开收入是多少？", modelConsent: true });
  assert.equal(result.ok, true);
  assert.equal(client.calls.length, 2);
  assert.equal(result.toolCalls.length, 1);
  assert.equal(result.toolCalls[0].name, "lookup_public_company");
  assert.equal(result.toolCalls[0].result.company.ticker, "CRWV");
  assert.equal(result.toolCalls[0].result.facts[0].value, 3661000000);
  assert.match(result.answer, /36\.61/);
});

test("session draft carry merges follow-up supplements into the first-turn draft", async () => {
  const healthyText = JSON.stringify(getPresetV021("healthy"));
  const scenariosTurn1 = [
    { message: { tool_calls: [{ id: "c1", function: { name: "assess_prompt", arguments: JSON.stringify({ text: healthyText }) } }] } },
    { message: { content: "第一轮评估完成。" }, finishReason: "stop" }
  ];
  const scenariosTurn2 = [
    // 模型传了一个伪造的 carryDraft —— 服务端注入必须覆盖它
    { message: { tool_calls: [{ id: "c2", function: { name: "assess_prompt", arguments: JSON.stringify({ text: "补充：本月输入 token 64M、输出 token 16M、有效率 94%。", carryDraft: { label: "FAKE" } }) } }] } },
    { message: { content: "第二轮合并重评完成。" }, finishReason: "stop" }
  ];
  const { assistant } = buildAssistant([...scenariosTurn1, ...scenariosTurn2]);
  const sessionId = "sess-carry-1";
  const first = await assistant.askRisk({ prompt: healthyText, modelConsent: true, sessionId });
  assert.equal(first.toolCalls[0].result.authoritative.CCI, 929);

  const second = await assistant.askRisk({ prompt: "补充：本月输入 token 64M、输出 token 16M、有效率 94%。", modelConsent: true, sessionId });
  assert.equal(second.toolCalls[0].ok, true);
  assert.equal(second.toolCalls[0].result.authoritative.CCI, 929, "carried draft must survive the follow-up turn");
  assert.equal(second.toolCalls[0].result.merged.label, "Healthy Merchant", "server-carried draft wins over a model-fabricated carryDraft");
  assert.equal(second.toolCalls[0].result.merged.inputTokensM, 64, "new text fields override the carried draft");
});

test("a submitted evidence pack is attached deterministically and carried into the next agent turn", async () => {
  const pack = JSON.stringify({
    version: "evidence-pack/v0.1", asOf: "2026-08-31T00:00:00Z",
    sourceDomain: "billing", coveragePct: 98,
    fields: { repaymentRatePct: 96, overdue30Pct: 2 }
  });
  const { assistant, client } = buildAssistant([
    { message: { tool_calls: [{ id: "c2", function: { name: "assess_prompt", arguments: "{}" } }] } },
    { message: { content: "已合并重评。" }, finishReason: "stop" }
  ]);
  const sessionId = "sess-evidence-carry-1";
  await assistant.askRisk({ prompt: JSON.stringify(getPresetV021("healthy")), modelConsent: false, sessionId });
  const first = await assistant.askRisk({ prompt: pack, modelConsent: true, sessionId });
  assert.deepEqual(first.evidenceReceipt.attachedFields, ["repaymentRatePct", "overdue30Pct"]);
  assert.equal(client.calls.length, 0);

  const second = await assistant.askRisk({ prompt: "补充：本月输入 token 64M、输出 token 16M。", modelConsent: true, sessionId });
  const merged = second.toolCalls[0].result.merged;
  assert.equal(merged.repaymentRatePct, 96);
  assert.equal(merged.inputTokensM, 64);
  const attested = merged.evidence.filter(record => record.attestation?.connector === "evidence-pack-v1");
  assert.equal(attested.length, 2);
});

test("a prose-only response to an assessment request is a pending task in JSON and SSE", async () => {
  const prompt = "请评估这家 AI 算力运营商本月的信用风险，并说明还缺哪些证据。";
  for (const entry of ["askRisk", "askRiskStream"]) {
    const events = [];
    const { assistant, audit } = buildAssistant([
      { delta: "资料已收到。", message: { content: "资料已收到。" }, finishReason: "stop" }
    ]);
    const result = await assistant[entry]({ prompt, modelConsent: true, onEvent: event => events.push(event) });
    assert.equal(result.assessmentTask.status, "waiting-for-evidence");
    assert.ok(result.assessmentTask.missingFields.includes("revenueUsd"));
    assert.equal(audit.events[0].run.phase, "waiting");
    assert.doesNotMatch(result.answer, /资料已收到/);
    assert.ok(!events.some(event => event.type === "delta"));
    if (entry === "askRiskStream") assert.deepEqual(events.at(-1).result.assessmentTask, result.assessmentTask);
  }
});

test("the same case survives policy changes, a restart, and conflicting follow-up evidence", async t => {
  const directory = mkdtempSync(join(tmpdir(), "flowcredit-assessment-case-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const sessionId = "chat-622ebca5-1aae-4829-b9e7-0fcf6eea963a";
  const initial = { taskType: "inference", revenueUsd: 100000 };
  const intake = { message: { tool_calls: [{ id: "c1", function: { name: "assess_prompt", arguments: "{}" } }] } };
  const narrative = { message: { content: "私有脚本回复：CCI 9999，已经完成。" } };
  const first = buildAssistant([], { cases: createAssessmentCases({ directory }) });
  const submitted = await first.pipeline.buildChatPayload({ prompt: JSON.stringify(initial), sessionId }, "first");
  assert.equal(submitted.body.assessmentTask.caseId, sessionId);

  const restartedStore = createAssessmentCases({ directory });
  const restarted = buildAssistant([intake, narrative], { cases: restartedStore });
  const resumed = await restarted.assistant.askRiskStream({ prompt: "继续评估", sessionId, modelConsent: true });
  assert.equal(resumed.assessmentTask.assessmentFingerprint, submitted.body.assessmentTask.assessmentFingerprint);
  const supplemented = await restarted.assistant.askRiskStream({
    prompt: '{"computeSpendUsd":58000}', sessionId, modelConsent: true
  });
  assert.deepEqual(supplemented.toolCalls[0].result.merged, { ...initial, computeSpendUsd: 58000 });
  assert.doesNotMatch(supplemented.answer, /9999/);

  const pack = JSON.stringify({ version: "evidence-pack/v0.1", asOf: "2026-12-01T00:00:00Z", sourceDomain: "billing",
    fields: { computeSpendUsd: 58000, revenueUsd: 103000 }, note: "raw-pack-note" });
  const attached = await restarted.pipeline.buildChatPayload({ prompt: pack, sessionId }, "pack");
  assert.deepEqual(attached.body.evidenceReceipt.attachedFields, ["computeSpendUsd"]);
  assert.equal(attached.body.evidenceReceipt.mismatched[0].field, "revenueUsd");
  assert.equal(restartedStore.get(sessionId).draft.revenueUsd, 100000);
  const caseFile = join(directory, readdirSync(directory)[0]);
  assert.doesNotMatch(readFileSync(caseFile, "utf8"), /raw-pack-note|私有脚本回复|9999/);

  const next = buildAssistant([], { cases: createAssessmentCases({ directory }) });
  const replay = await next.assistant.askRisk({ prompt: "恢复评估", sessionId, modelConsent: false });
  assert.equal(replay.assessmentTask.assessmentFingerprint, attached.body.assessmentTask.assessmentFingerprint);
  assert.equal(replay.assessmentTask.status, "waiting-for-evidence");
  assert.equal((await next.pipeline.buildChatPayload({ prompt: "继续评估", sessionId: "different-case" }, "other")).body.assessmentTask.code, "CASE_NOT_FOUND");
  await next.pipeline.buildChatPayload({ prompt: '{"computeSpendUsd":59000}', sessionId }, "corrected");
  assert.ok(!restartedStore.get(sessionId).draft.evidence.some(record => record.field === "computeSpendUsd"));
});

test("a model failure after assessment delivers the existing tool result and saves the case", async () => {
  const cases = createAssessmentCases();
  const { assistant, client } = buildAssistant([
    { message: { tool_calls: [{ id: "c1", function: { name: "assess_prompt", arguments: "{}" } }] } },
    { throw: Object.assign(new Error("fixture outage"), { code: "MODEL_HTTP_ERROR" }) }
  ], { cases });
  const sessionId = "outage-case";
  const result = await assistant.askRisk({ prompt: '{"taskType":"inference","revenueUsd":100000}', sessionId, modelConsent: true });
  assert.equal(client.calls.length, 3);
  assert.equal(result.harnessStatus, "unavailable");
  assert.equal(result.assessmentTask.status, "waiting-for-evidence");
  assert.equal(result.assessmentTask.assessmentFingerprint, result.toolCalls[0].assessmentFingerprint);
  assert.equal(result.toolCalls.length, 1);
  assert.equal(cases.get(sessionId).draft.revenueUsd, 100000);
});

test("a cancelled SSE turn does not save a staged case draft", async () => {
  const cases = createAssessmentCases();
  const signal = new AbortController();
  const { assistant, audit } = buildAssistant([
    { message: { tool_calls: [{ id: "c1", function: { name: "assess_prompt", arguments: "{}" } }] } },
    { message: { content: "已处理。" } }
  ], { cases });
  const sessionId = "cancelled-case";
  const result = await assistant.askRiskStream({
    prompt: '{"taskType":"inference","revenueUsd":100000}', sessionId, modelConsent: true, signal: signal.signal,
    onEvent: event => { if (event.type === "tool") signal.abort(); }
  });
  assert.equal(result.assessmentTask.status, "cancelled");
  assert.equal(cases.get(sessionId), null);
  assert.equal(audit.events[0].run.phase, "cancelled");
});

test("a stale case revision cannot overwrite a newer draft", () => {
  const cases = createAssessmentCases();
  assert.equal(cases.save("concurrent", 0, { revenueUsd: 10 }), true);
  const { revision } = cases.get("concurrent");
  assert.equal(cases.save("concurrent", revision, { revenueUsd: 10, computeSpendUsd: 8 }), true);
  assert.equal(cases.save("concurrent", revision, { revenueUsd: 10, computeSpendUsd: 6 }), false);
  assert.equal(cases.get("concurrent").draft.computeSpendUsd, 8);
});

test("ordinary intake with an insufficient-information condition remains assessable", async () => {
  const { assistant } = buildAssistant([]);
  const prompt = "请评估 AI 推理服务商，月收入 10 万美元，算力支出 5.8 万美元。如果信息不足，请明确告诉我还缺哪些数据。";
  const result = await assistant.askRisk({ prompt, modelConsent: false });
  assert.ok(result.toolCalls.some(call => call.name === "assess_draft"));
  assert.notEqual(result.code, "SCENARIO_NOT_DELIVERED");
});

const REFORM_02D_CASES = [
  {
    id: "A1",
    prompt: "同一客户 output token 用量从 100 涨到 180（百万），单价从 1.30 降到 1.20 美元/百万；input token 用量 400→500、单价不变；另一个客户 input 用量 200→150、output 40→60 且单价各降 0.10。收入变化里用量和价格各占多少？增长健康吗？",
    answer: "客户 1 收入 100×1.30=130，180×1.20=216，变化 216-130=86；这是用量和价格的分解。"
  },
  {
    id: "B1",
    prompt: "我们签了每月 90 万美元固定算力采购，可用容量 1,000 小时，售价 90 美元/小时、变动成本 60 美元/小时，已签需求 600 小时。这笔承诺能覆盖吗？需要多少小时才回本？",
    answer: "单位毛利 90-60=30；回本小时数 900000/30=30000，远高于 1000 小时容量。"
  },
  {
    id: "C2",
    prompt: "2026 年 6 月这个季度，我们的账单系统汇总收入是 98,000 美元，但 SEC 10-Q 显示 5,000,000 美元。哪个对？评估该用哪个数？",
    answer: "SEC 10-Q 的 5,000,000 美元是法定披露；账单系统 98,000 美元可能是子系统。评估应以 SEC 为基准。"
  },
  {
    id: "D1",
    prompt: "客服 agent 每月自动解决 62,000 张工单、升级给人工 38,000 张。人工每张 6.50 美元，agent 每张 0.42 美元（含升级工单的 token），平台固定费每月 18,000 美元。这个 agent 每月净价值多少？如果只按自动解决的工单算会差多少？需要哪些假设才成立？",
    answer: "总工单 62000+38000=100000；节省 62000*6.50=403000；agent 成本 100000*0.42=42000；净 403000-42000-18000=343000。"
  },
  {
    id: "F2",
    prompt: "CFO 说我们历史回款率 96%，但这次提交的账单里，9 月 20 日到期的那张 10,000 美元只收到 5,000。评估到底该用 96% 还是 50%？两个数能不能同时成立？",
    answer: "96% 是历史整体平均，50% 是单笔异常；两者可以同时成立，评估用 96% 并标记该笔。"
  }
];

for (const item of REFORM_02D_CASES) {
  test(`reform02d delivery preserves a self-contained ${item.id} answer`, async () => {
    const { assistant } = buildAssistant([{ message: { content: item.answer } }]);
    const result = await assistant.askRisk({ prompt: item.prompt, modelConsent: true });
    assert.equal(result.ok, true);
    assert.notEqual(result.code, "SCENARIO_NOT_DELIVERED");
    assert.notEqual(result.code, "UNGROUNDED_ANSWER");
    assert.equal(result.delivery?.replaced, false);
    assert.equal(result.delivery?.mode, "deliver-model-with-caveat");
    assert.ok(result.evidenceProfile);
    assert.match(result.answer, /证据边界|客户|回本|SEC|工单|96%/);
  });
}

test("reform02d external company fact without tool evidence is refused", async () => {
  const { assistant } = buildAssistant([{ message: { content: "CoreWeave 的净利润是 12 亿美元。" } }]);
  const result = await assistant.askRisk({ prompt: "CoreWeave 的净利润是多少？", modelConsent: true });
  assert.equal(result.ok, false);
  assert.equal(result.code, "UNGROUNDED_ANSWER");
  assert.equal(result.reason, "external-fact");
  assert.equal(result.delivery?.mode, "refuse-external");
  assert.equal(result.answer.includes("12 亿"), false);
});

test("reform02d bounded repair corrects an arithmetic claim once", async () => {
  const { assistant, client } = buildAssistant([
    { message: { content: "回本小时数 900000/30=40000。" } },
    { message: { content: "回本小时数 900000/30=30000。" } }
  ]);
  const result = await assistant.askRisk({
    prompt: "固定采购 900,000 美元，每小时毛利 30 美元。回本需要多少小时？",
    modelConsent: true
  });
  assert.equal(client.calls.length, 2);
  assert.equal(result.repair?.attempted, true);
  assert.equal(result.repair?.accepted, true);
  assert.match(result.answer, /30000/);
  assert.equal(result.claimFindings.some(finding => finding.code === "CALCULATION_MISMATCH"), false);
});

test("reform02d rejects a repair that denies the supplied figures", async () => {
  const { assistant } = buildAssistant([
    { message: { content: "回本小时数 900000/30=40000。" } },
    { message: { content: "原始信息中未提供任何具体数值，无法计算。" } }
  ]);
  const result = await assistant.askRisk({
    prompt: "固定采购 900,000 美元，每小时毛利 30 美元。回本需要多少小时？",
    modelConsent: true
  });
  assert.equal(result.repair?.attempted, true);
  assert.equal(result.repair?.accepted, false);
  assert.equal(result.answer.includes("未提供任何具体数值"), false);
});




test("knowledgePack is injected into the harness system message", async () => {
  const { assistant, client } = buildAssistant([
    { message: { role: "assistant", content: "4" } }
  ], { knowledgePack: () => "KNOWLEDGE_PACK_SENTINEL" });
  const result = await assistant.askRisk({ prompt: "2+2 等于多少？", modelConsent: true });
  assert.equal(result.ok, true);
  assert.ok(client.calls.length >= 1);
  assert.ok(String(client.calls[0].messages[0].content).includes("KNOWLEDGE_PACK_SENTINEL"));
});
