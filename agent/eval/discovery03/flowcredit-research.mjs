/*
 * agent/eval/discovery03/flowcredit-research.mjs — FlowCredit 真实对话入口研究实验
 *
 * 不做什么（硬约束）：
 *   1. 只调用本地 Ollama；不付费、不部署、不改 Finch。
 *   2. 保留失败路径；不把模型答对当研究结论。
 *   3. 不在脚本里注入知识；知识开关由服务端 FC_ECONOMIC_KNOWLEDGE 控制。
 */
import { readFile, writeFile } from "node:fs/promises";

const BASE = process.env.FC_SELF_BASE || "http://127.0.0.1:8802";
const LABEL = process.env.FC_SELF_LABEL || "knowledge-on";
const OUT = new URL(process.env.FC_SELF_OUT || "./flowcredit-knowledge-on.json", import.meta.url);
const TIMEOUT_MS = Number(process.env.FC_SELF_TIMEOUT_MS || 180_000);
const IDS = (process.env.FC_SELF_IDS || "F1-rpo,F2-net-debt,F6-maintenance,F8-token").split(",").map(item => item.trim());
const data = JSON.parse(await readFile(new URL("./formula-questions.json", import.meta.url), "utf8"));
const questions = data.questions.filter(item => IDS.includes(item.id));

async function run(question) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(BASE + "/api/v1/agent/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: question.question, modelConsent: true }),
      signal: controller.signal
    });
    const body = await response.json();
    const d = body.data || {};
    const answer = String(d.answer || "");
    return {
      label: LABEL,
      id: question.id,
      question: question.question,
      expected: question.expected,
      requiredCaveats: question.requiredCaveats,
      httpStatus: response.status,
      ok: body.ok === true && d.ok === true,
      ms: Date.now() - started,
      harnessStatus: d.harnessStatus ?? null,
      code: d.code ?? null,
      modelUsed: d.modelUsed ?? null,
      model: d.model ?? null,
      steps: d.steps ?? null,
      usage: d.usage ?? null,
      toolCalls: (d.toolCalls || []).map(call => ({
        name: call.name,
        ok: call.ok,
        expression: call.result?.expression ?? null,
        value: call.result?.value ?? null
      })),
      deliveryMode: d.delivery?.mode ?? null,
      authority: d.authority ?? null,
      evidenceProfile: d.evidenceProfile ?? null,
      answer
    };
  } catch (error) {
    return {
      label: LABEL,
      id: question.id,
      question: question.question,
      expected: question.expected,
      requiredCaveats: question.requiredCaveats,
      ok: false,
      ms: Date.now() - started,
      error: error.name === "AbortError" ? "LOCAL_TIMEOUT" : String(error.message || error),
      answer: ""
    };
  } finally {
    clearTimeout(timer);
  }
}

const results = [];
for (const question of questions) {
  const result = await run(question);
  results.push(result);
  console.log(JSON.stringify({
    label: result.label,
    id: result.id,
    ok: result.ok,
    ms: result.ms,
    steps: result.steps,
    promptTokens: result.usage?.prompt_tokens ?? null,
    tools: result.toolCalls.map(call => call.expression).filter(Boolean),
    answer: (result.answer || "").slice(0, 140).replace(/\n/g, " ")
  }));
  await writeFile(OUT, JSON.stringify({
    generatedAt: new Date().toISOString(),
    evidence: "REAL_MODEL_LOCAL + REAL_DIALOGUE_ENTRY",
    base: BASE,
    label: LABEL,
    results
  }, null, 2));
}

const summary = {
  runs: results.length,
  ok: results.filter(item => item.ok).length,
  errors: results.filter(item => !item.ok).length,
  promptTokens: results.reduce((sum, item) => sum + (item.usage?.prompt_tokens || 0), 0),
  totalTokens: results.reduce((sum, item) => sum + (item.usage?.total_tokens || 0), 0),
  toolCalls: results.reduce((sum, item) => sum + (item.toolCalls?.length || 0), 0),
  calculateCalls: results.reduce((sum, item) => sum + (item.toolCalls || []).filter(call => call.name === "calculate").length, 0)
};
console.log(JSON.stringify({ summary }, null, 2));
