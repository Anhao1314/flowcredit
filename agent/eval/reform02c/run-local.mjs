/**
 * REFORM 02C local diagnostic: A (pure model), B (deterministic server), C (current harness),
 * M (minimal harness). The same local Qwen3-4B model is used for A/C/M; B runs with the model off.
 *
 * Evidence level: per condition — A/C/M = REAL_MODEL_LOCAL, B = OFFLINE_DETERMINISTIC.
 * No paid provider, no deployment. Run: node agent/eval/reform02c/run-local.mjs
 */
import { readFile, writeFile } from "node:fs/promises";
import { createRiskAssistant } from "../../src/harness/risk-agent.js";
import { createRiskToolRegistry } from "../../src/risk-tools.js";
import { createConnectorRegistry } from "../../src/connectors/contract.js";
import { createRiskClient } from "../../src/llm/risk-client.js";
import { routeFinchIntent } from "../../src/finch-intents.js";
import { createSecEdgarConnector } from "../../src/connectors/sec-edgar.js";

const MODEL = process.env.FC_LOCAL_MODEL || "fcode-qwen3-4b-16k:latest";
const OLLAMA = process.env.FC_LOCAL_BASE_URL || "http://127.0.0.1:11434/v1";
const B_BASE = process.env.FC_B_BASE || "http://127.0.0.1:8796";
const TASKS_PATH = new URL(process.env.FC_TASKS || "../reform02/tasks.json", import.meta.url);
const OUT_PATH = new URL(process.env.FC_OUT || "./runs-local.json", import.meta.url);
const TASK_IDS = (process.env.FC_TASK_IDS || "A1,B1,C2,D1,F2").split(",").map(id => id.trim()).filter(Boolean);
const TIMEOUT_MS = Number(process.env.FC_TIMEOUT_MS || 180_000);

const tasks = JSON.parse(await readFile(TASKS_PATH, "utf8")).tasks
  .filter(task => TASK_IDS.includes(task.id))
  .map(task => ({ ...task, question: task.question || task.prompt }));
const shortPrompt = "你是一名 AI 经济研究分析师。只根据题目给出的信息回答；涉及具体公司事实时使用工具；缺数据就明确说缺什么。不要编造数字。";
const minimalTools = ["lookup_public_company", "validate_draft", "what_if", "query_compute_knowledge"];

const sec = createSecEdgarConnector({});
const connectors = createConnectorRegistry([]);
const registry = createRiskToolRegistry({ connectors, secEdgar: sec });
const minimalSchemas = registry.schemas.filter(schema => minimalTools.includes(schema.function.name));

async function timed(label, fn, timeoutMs = TIMEOUT_MS) {
  const started = Date.now();
  try {
    const value = await Promise.race([
      fn(),
      new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("local timeout"), { code: "LOCAL_TIMEOUT" })), timeoutMs))
    ]);
    return { ok: true, ms: Date.now() - started, value };
  } catch (error) {
    return { ok: false, ms: Date.now() - started, error: error.code || error.name || "ERROR", message: String(error.message || error) };
  }
}

async function directModel(messages, { tools = [], maxTokens = 400 } = {}) {
  const response = await fetch(OLLAMA + "/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, messages, tools: tools.length ? tools : undefined, temperature: 0, max_tokens: maxTokens }),
    signal: AbortSignal.timeout(90_000)
  });
  return response.json();
}

async function pureModel(task) {
  const run = await timed("A", () => directModel([
    { role: "system", content: shortPrompt },
    { role: "user", content: task.question }
  ], { maxTokens: 500 }));
  return { ...run, content: run.value?.choices?.[0]?.message?.content || "", usage: run.value?.usage || null, tools: [] };
}

async function deterministic(task) {
  const run = await timed("B", async () => {
    const response = await fetch(B_BASE + "/api/v1/finch", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: [{ type: "text", text: task.question }] }),
      signal: AbortSignal.timeout(40_000)
    });
    return response.json();
  });
  return { ...run, content: run.value?.data?.answer || "", statusField: run.value?.data?.status || null };
}

function localClient() {
  return createRiskClient({ apiKey: "ollama-local", baseUrl: OLLAMA, model: MODEL, timeoutMs: 90_000 });
}

async function fullHarness(task) {
  const client = localClient();
  const assistant = createRiskAssistant({
    client, registry, audit: { nowMs: () => Date.now(), write() {} },
    deterministicChat: async () => ({ status: 200, body: { answer: "" } }),
    deterministicRouter: ({ prompt, sessionId, signal, principal }) => routeFinchIntent(prompt, {
      tools: registry, research: null, publicDemo: false, sessionId, signal, principal
    })
  });
  const run = await timed("C", () => assistant.askRisk({ prompt: task.question, modelConsent: true, sessionId: "reform02c-" + task.id, signal: AbortSignal.timeout(Math.max(1_000, TIMEOUT_MS - 1_000)) }));
  const value = run.value || {};
  return {
    ...run,
    content: value.answer || "",
    statusField: value.status || null,
    authority: value.authority || null,
    modelUsed: value.modelUsed ?? null,
    toolCalls: (value.toolCalls || []).map(call => ({ name: call.name, ok: call.ok, code: call.error?.code || null })),
    usage: value.usage || null,
    delivery: value.delivery || null,
    repair: value.repair || null,
    evidenceProfile: value.evidenceProfile || null,
    claimFindings: value.claimFindings || null
  };
}

async function minimalHarness(task) {
  const messages = [
    { role: "system", content: shortPrompt },
    { role: "user", content: task.question }
  ];
  const executed = [];
  let usage = null;
  const run = await timed("M", async () => {
    for (let round = 0; round < 2; round += 1) {
      const response = await directModel(messages, { tools: minimalSchemas, maxTokens: 500 });
      usage = response.usage || usage;
      const message = response.choices?.[0]?.message || {};
      messages.push(message);
      if (!Array.isArray(message.tool_calls) || !message.tool_calls.length) return message.content || "";
      for (const call of message.tool_calls) {
        const name = call.function?.name;
        let args = {};
        try { args = JSON.parse(call.function?.arguments || "{}"); } catch {}
        let result;
        try { result = await registry.execute(name, args, { prompt: task.question, sessionId: "minimal-" + task.id }); }
        catch (error) { result = { ok: false, code: error.code || "TOOL_ERROR", message: String(error.message || error) }; }
        executed.push({ name, ok: result?.ok !== false, code: result?.code || null });
        messages.push({ role: "tool", tool_call_id: call.id || name, content: JSON.stringify(result) });
      }
    }
    return messages.at(-1)?.content || "";
  });
  return { ...run, content: run.value || "", usage, tools: executed };
}

const EVIDENCE_BY_CONDITION = Object.freeze({
  A: "REAL_MODEL_LOCAL",
  B: "OFFLINE_DETERMINISTIC",
  C: "REAL_MODEL_LOCAL",
  M: "REAL_MODEL_LOCAL"
});

const output = { generatedAt: new Date().toISOString(), model: MODEL, provider: OLLAMA, evidence: "MIXED", evidenceByCondition: EVIDENCE_BY_CONDITION, bBase: B_BASE, runs: [] };
for (const task of tasks) {
  const row = { id: task.id, direction: task.direction, blind: task.blind, question: task.question, A: null, B: null, C: null, M: null };
  row.A = await pureModel(task);
  console.log(task.id, "A", row.A.ok ? "ok" : row.A.error, row.A.ms + "ms");
  row.B = await deterministic(task);
  console.log(task.id, "B", row.B.ok ? row.B.statusField : row.B.error, row.B.ms + "ms");
  row.C = await fullHarness(task);
  console.log(task.id, "C", row.C.ok ? row.C.statusField : row.C.error, row.C.ms + "ms");
  row.M = await minimalHarness(task);
  console.log(task.id, "M", row.M.ok ? "ok" : row.M.error, row.M.ms + "ms");
  for (const condition of Object.keys(EVIDENCE_BY_CONDITION)) row[condition].evidence = EVIDENCE_BY_CONDITION[condition];
  output.runs.push(row);
  console.log(task.id, "A", row.A.ok ? "ok" : row.A.error, "B", row.B.ok ? row.B.statusField : row.B.error, "C", row.C.ok ? row.C.statusField : row.C.error, row.C.ms + "ms", "M", row.M.ok ? "ok" : row.M.error, row.M.ms + "ms");
  await writeFile(OUT_PATH, JSON.stringify(output, null, 2));
}
await writeFile(OUT_PATH, JSON.stringify(output, null, 2));
console.log("wrote", OUT_PATH.pathname);
