/*
 * agent/eval/integrity-reform-01/consent-paths.mjs — P0-01 路径矩阵
 *
 * 不做什么（硬约束）：
 *   1. 只调用现有 harness；不修改源码。
 *   2. 只使用脚本化模型；不联网。
 *   3. 区分“router 返回 deterministic-tools”与“deterministic-router”两条路径。
 */
import { writeFile } from "node:fs/promises";
import { createRiskAssistant } from "../../src/risk-assistant.js";
import { createAssessmentCases } from "../../src/assessment-cases.js";

function assistantWith({ router, chatCalls }) {
  const client = {
    model: "scripted-consent",
    configured: () => true,
    chat: async () => {
      chatCalls.count += 1;
      return { message: { role: "assistant", content: "ACME 2024 年收入为 [未核实]。" }, usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 } };
    },
    chatStream: async ({ onDelta }) => {
      if (onDelta) onDelta("unverified");
      return { message: { role: "assistant", content: "fallback" }, usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 } };
    }
  };
  return createRiskAssistant({
    client,
    registry: { schemas: [], get: () => null },
    audit: { nowMs: () => Date.now(), write: () => true },
    deterministicChat: async () => ({ status: 200, body: { answer: "deterministic fallback" } }),
    deterministicRouter: router,
    cases: createAssessmentCases()
  });
}

const routerPlain = async () => ({ answer: "ACME 2024 年收入为 100 亿美元。", tool: "lookup_public_company" });
const routerGrounded = async () => ({ answer: "ACME 2024 年收入为 100 亿美元。", tool: "lookup_public_company", assessmentFingerprint: "fp-control" });

const rows = [];
for (const [id, mode, router] of [
  ["P0-01-ask-router", "ask", routerPlain],
  ["P0-01-stream-router", "stream", routerPlain],
  ["P0-01-ask-grounded-control", "ask", routerGrounded],
  ["P0-01-stream-grounded-control", "stream", routerGrounded]
]) {
  const chatCalls = { count: 0 };
  const assistant = assistantWith({ router, chatCalls });
  const prompt = "ACME 2024 年的收入是多少？";
  const result = mode === "ask"
    ? await assistant.askRisk({ prompt, modelConsent: false })
    : await assistant.askRiskStream({ prompt, modelConsent: false });
  rows.push({
    id,
    mode,
    consent: false,
    router: router === routerGrounded ? "grounded" : "plain",
    chatCalls: chatCalls.count,
    answer: result.answer,
    authority: result.authority ?? null,
    modelUsed: result.modelUsed ?? null,
    repair: result.repair ?? null
  });
}

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "SCRIPTED_MODEL + OFFLINE",
  rows,
  summary: {
    reproduced: rows.filter(row => row.router === "plain" && row.chatCalls > 0).length,
    controlsClean: rows.filter(row => row.router === "grounded" && row.chatCalls === 0).length
  }
};
await writeFile(new URL("./consent-paths.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify(output, null, 2));
