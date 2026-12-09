/*
 * agent/eval/integrity-reform-01/reproduce.mjs — P0/P1 离线复现
 *
 * 不做什么（硬约束）：
 *   1. 不修改核心源码；只调用现有函数与脚本化模型/注册表。
 *   2. 不联网、不调用真实模型、不写生产状态。
 *   3. 只记录事实与代码位置；不提出或实施修复。
 */
import { writeFile } from "node:fs/promises";
import { verifyClaims } from "../../src/evidence-profile.js";
import { evaluateExpression } from "../../src/calculation.js";
import { createRiskAssistant } from "../../src/risk-assistant.js";
import { createAssessmentCases } from "../../src/assessment-cases.js";
import { principalResearchId, researchIdFor, scopedId } from "../../src/unified-gateway.js";

const results = [];
function record(id, data) { results.push({ id, ...data }); }

function memoryAudit() {
  return { nowMs: () => Date.now(), write: () => true };
}

function buildAssistant({ chat, chatStream, registry, deterministicRouter = null }) {
  const client = {
    model: "scripted-integrity",
    configured: () => true,
    chat,
    ...(chatStream ? { chatStream } : {})
  };
  const assistant = createRiskAssistant({
    client,
    registry: registry || { schemas: [], get: () => null },
    audit: memoryAudit(),
    deterministicChat: async () => ({ status: 200, body: { answer: "deterministic fallback" } }),
    deterministicRouter,
    cases: createAssessmentCases()
  });
  return { assistant, client };
}

// P0-01: modelConsent=false, router rescue yields authority deterministic-router,
// reviewAndRepair is not excluded and calls model.chat.
{
  let calls = 0;
  const { assistant } = buildAssistant({
    chat: async () => {
      calls += 1;
      return { message: { role: "assistant", content: "ACME 2024 年收入为 [未核实]。" }, usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
    },
    registry: { schemas: [], get: () => null },
    deterministicRouter: async () => ({ answer: "ACME 2024 年收入为 100 亿美元。", tool: "lookup_public_company" })
  });
  const result = await assistant.askRisk({ prompt: "ACME 2024 年的收入是多少？", modelConsent: false });
  record("P0-01", {
    title: "modelConsent=false 经 router rescue 仍调用模型",
    chatCalls: calls,
    ok: result.ok,
    authority: result.authority,
    modelUsed: result.modelUsed,
    answer: result.answer,
    code: result.code ?? null,
    repair: result.repair ?? null,
    reproduced: calls > 0
  });
}

// P0-02: a prompt number (debt 200) grounds an unrelated metric claim (net income 200).
{
  const review = verifyClaims({ answer: "净利润为 200 美元。", prompt: "收入 100 美元，债务 200 美元。" });
  record("P0-02", {
    title: "数字存在性被当作经济事实成立",
    errors: review.errors.length,
    findings: review.findings,
    types: review.evidenceProfile.types,
    answer: review.answer,
    reproduced: review.errors.length === 0
  });
}

// P0-03: 13-digit amount is filtered by claimTokens before verification.
{
  const review = verifyClaims({ answer: "收入为 1234567890123 美元。", prompt: "收入 100 美元。" });
  record("P0-03", {
    title: "大额金额被 12 位以上整数过滤逃逸",
    errors: review.errors.length,
    findings: review.findings,
    answer: review.answer,
    reproduced: review.errors.length === 0
  });
}

// P0-04: unsourced operands can be laundered through a correct calculate equation.
{
  const review = verifyClaims({ answer: "净利润为 98765 美元（98764+1=98765）。", prompt: "收入 100 美元，成本 50 美元。" });
  record("P0-04", {
    title: "计算洗白：无来源操作数经正确算式获得 COMPUTED",
    errors: review.errors.length,
    findings: review.findings,
    types: review.evidenceProfile.types,
    answer: review.answer,
    reproduced: review.answer.includes("98765") && review.evidenceProfile.types.includes("COMPUTED")
  });
}

// P0-05: one correct equation downgrades an unrelated unsupported number to warning.
{
  const review = verifyClaims({ answer: "100-50=50。净利润为 98765 美元。", prompt: "收入 100 美元，成本 50 美元。" });
  const finding = review.findings.find(item => item.token === "98765");
  record("P0-05", {
    title: "局部正确算式使无关数字降级为 warning",
    errors: review.errors.length,
    finding,
    answer: review.answer,
    reproduced: finding?.severity === "warning" && review.answer.includes("98765")
  });
}

// P0-06: tool schemas are omitted from pre-flight budget; post-response usage is not rechecked.
{
  let calls = 0;
  const hugeSchema = [{
    type: "function",
    function: { name: "dummy", description: "x".repeat(300_000), parameters: { type: "object", properties: {} } }
  }];
  const { assistant } = buildAssistant({
    chat: async () => {
      calls += 1;
      return { message: { role: "assistant", content: "无法确定。" }, usage: { prompt_tokens: 20_000, completion_tokens: 20_000, total_tokens: 40_000 } };
    },
    registry: { schemas: hugeSchema, get: () => null }
  });
  const result = await assistant.askRisk({ prompt: "2+2 等于多少？", modelConsent: true });
  record("P0-06", {
    title: "工具 Schema 未进入预算；40k usage 后仍返回 ok",
    schemaBytes: Buffer.byteLength(JSON.stringify(hugeSchema)),
    chatCalls: calls,
    ok: result.ok,
    harnessStatus: result.harnessStatus,
    usage: result.usage,
    reproduced: calls > 0 && result.ok === true && (result.usage?.total_tokens ?? 0) >= 40_000
  });
}

// P1-01: save ID and query ID diverge for non-legacy principals.
{
  const saved = principalResearchId("alice", "s1", "A", "q");
  const queried = researchIdFor(scopedId("alice", "s1"), "A", "q");
  record("P1-01", {
    title: "非 legacy principal 的保存 ID 与查询 ID 不一致",
    saved,
    queried,
    equal: saved === queried,
    reproduced: saved !== queried
  });
}

// P1-02: stream delta carries an unverified number before final verification.
{
  const events = [];
  const { assistant } = buildAssistant({
    chat: async () => ({ message: { role: "assistant", content: "ok" }, usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }),
    chatStream: async ({ onDelta }) => {
      onDelta("净利润是 98765 美元。");
      return { message: { role: "assistant", content: "净利润是 50 美元。" }, usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }, finishReason: "stop" };
    }
  });
  const result = await assistant.askRiskStream({ prompt: "收入 100 美元，成本 50 美元，净利润是多少？", modelConsent: true, onEvent: event => events.push(event) });
  const deltas = events.filter(event => event.type === "delta").map(event => event.text);
  record("P1-02", {
    title: "SSE delta 先交付未核验金额，final 再纠正",
    deltas,
    finalAnswer: result.answer,
    deltaContainsUnverified: deltas.some(text => text.includes("98765")),
    reproduced: deltas.some(text => text.includes("98765")) && !String(result.answer).includes("98765")
  });
}

// P1-03: arithmetic precision and input semantics boundaries.
{
  const a = evaluateExpression("0.1+0.2");
  const b = evaluateExpression("9007199254740992+1");
  const c = evaluateExpression("1,2+3");
  record("P1-03", {
    title: "确定性算术的浮点/整数/逗号边界",
    float: a.value,
    floatText: String(a.value),
    largeInteger: b.value,
    largeIntegerExact: b.value === 9007199254740993,
    commaExpression: c.value,
    commaParsedAs: "12+3",
    reproduced: a.value !== 0.3 && b.value === 9007199254740992 && c.value === 15
  });
}

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "OFFLINE_DETERMINISTIC + SCRIPTED_MODEL",
  results,
  summary: {
    total: results.length,
    reproduced: results.filter(item => item.reproduced).length,
    notReproduced: results.filter(item => !item.reproduced).length
  }
};
await writeFile(new URL("./reproduce.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify(output.summary, null, 2));
for (const item of results) console.log(item.reproduced ? "REPRODUCED" : "NOT_REPRODUCED", item.id, "-", item.title);
