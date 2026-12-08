/**
 * REFORM 02C tool-discovery probe: does the local model emit tool_calls when
 * the same prompt is paired with the minimal (4) vs full (22 base) tool schema set?
 *
 * This is a model-capability probe, not an execution test: it does not call the
 * tools. Evidence level: REAL_MODEL_LOCAL. No paid provider, no deployment.
 * Run: node agent/eval/reform02c/tool-probe.mjs
 */
import { writeFile } from "node:fs/promises";
import { createRiskToolRegistry } from "../../src/risk-tools.js";
import { createConnectorRegistry } from "../../src/connectors/contract.js";
import { createSecEdgarConnector } from "../../src/connectors/sec-edgar.js";

const MODEL = process.env.FC_LOCAL_MODEL || "fcode-qwen3-4b-16k:latest";
const OLLAMA = process.env.FC_LOCAL_BASE_URL || "http://127.0.0.1:11434/v1";
const OUT_PATH = new URL("./tool-probe.json", import.meta.url);

const registry = createRiskToolRegistry({
  connectors: createConnectorRegistry([]),
  secEdgar: createSecEdgarConnector({})
});
const allSchemas = registry.schemas;
const minimalNames = ["lookup_public_company", "validate_draft", "what_if", "query_compute_knowledge"];
const minimalSchemas = allSchemas.filter(schema => minimalNames.includes(schema.function.name));

const prompts = [
  {
    id: "explicit-tool",
    text: "请调用 lookup_public_company 工具查询 CoreWeave（CRWV）2025 财年的收入。只输出工具调用，不要解释。"
  },
  {
    id: "implicit-question",
    text: "CoreWeave（CRWV）2025 财年的收入是多少？"
  }
];

async function callModel(messages, tools) {
  const started = Date.now();
  try {
    const response = await fetch(OLLAMA + "/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, messages, tools, temperature: 0, max_tokens: 300 }),
      signal: AbortSignal.timeout(90_000)
    });
    const body = await response.json();
    return { ok: true, ms: Date.now() - started, body };
  } catch (error) {
    return { ok: false, ms: Date.now() - started, error: error.code || error.name || "ERROR", message: String(error.message || error) };
  }
}

const output = { generatedAt: new Date().toISOString(), model: MODEL, provider: OLLAMA, evidence: "REAL_MODEL_LOCAL", runs: [] };
for (const prompt of prompts) {
  for (const condition of [
    { id: "minimal-4", tools: minimalSchemas },
    { id: "full-22", tools: allSchemas }
  ]) {
    const run = await callModel([
      { role: "system", content: "你是 FlowCredit 的经济研究助手。需要公司事实时，优先调用提供的工具。" },
      { role: "user", content: prompt.text }
    ], condition.tools);
    const message = run.body?.choices?.[0]?.message || {};
    const row = {
      prompt: prompt.id,
      condition: condition.id,
      toolsAvailable: condition.tools.length,
      ok: run.ok,
      ms: run.ms,
      error: run.error || null,
      finishReason: run.body?.choices?.[0]?.finish_reason || null,
      toolCalls: (message.tool_calls || []).map(call => ({ name: call.function?.name || null, arguments: call.function?.arguments || null })),
      content: message.content || "",
      usage: run.body?.usage || null
    };
    output.runs.push(row);
    console.log(prompt.id, condition.id, "tools", row.toolsAvailable, "calls", row.toolCalls.map(call => call.name).join(",") || "none", "finish", row.finishReason, row.ms + "ms");
  }
}
await writeFile(OUT_PATH, JSON.stringify(output, null, 2));
console.log("wrote", OUT_PATH.pathname);
