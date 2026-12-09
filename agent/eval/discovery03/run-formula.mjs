/*
 * agent/eval/discovery03/run-formula.mjs — A/B/C 公式选择对照
 *
 * A: 纯模型
 * B: 模型 + calculate 工具
 * C: 模型 + calculate 工具 + 相关经济知识
 *
 * 不做什么（硬约束）：
 *   1. 不调用付费 API；只连本地 Ollama。
 *   2. 不为历史 S1–S5 写专用答案；只跑新设计的 F1–F8。
 *   3. 不把知识包当答案；知识只含方法、陷阱、证据与不确定性。
 *   4. 结果逐条落盘；失败保留，不覆盖。
 */
import { readFile, writeFile } from "node:fs/promises";
import { evaluateExpression } from "../../src/calculation.js";
import { selectKnowledge, formatKnowledgePack } from "./knowledge.mjs";

const MODEL = process.env.FC_LOCAL_MODEL || "fcode-qwen3-4b-16k:latest";
const OLLAMA = process.env.FC_LOCAL_BASE_URL || "http://127.0.0.1:11434/v1";
const OUT = new URL(process.env.FC_FORMULA_OUT || "./formula-runs.json", import.meta.url);
const CONDITIONS = (process.env.FC_FORMULA_CONDITIONS || "A,B,C").split(",").map(item => item.trim()).filter(Boolean);
const IDS = (process.env.FC_FORMULA_IDS || "").split(",").map(item => item.trim()).filter(Boolean);
const TIMEOUT_MS = Number(process.env.FC_FORMULA_TIMEOUT_MS || 120_000);
const MAX_TOOL_ROUNDS = 3;

const data = JSON.parse(await readFile(new URL("./formula-questions.json", import.meta.url), "utf8"));
const questions = data.questions.filter(item => !IDS.length || IDS.includes(item.id));

const BASE_SYSTEM = [
  "You are an economic research analyst. Answer in Chinese.",
  "Use only the numbers and facts in the question; do not invent external data.",
  "Show the formula, the result and the unit. Answer comparability questions explicitly.",
  "Be concise: verdict first, then the calculation, then one caveat line."
].join("\n");

const TOOL_SYSTEM = [
  "You are an economic research analyst. Answer in Chinese.",
  "You MUST call calculate FIRST for every arithmetic operation, before writing any explanation. Use one explicit expression per call.",
  "After the tool result, give a concise answer: verdict, formula, result, unit, one caveat. Use only the numbers in the question.",
  "Do not write a long preamble before calling the tool. Do not answer arithmetic from memory."
].join("\n");

const CALC_TOOL = {
  type: "function",
  function: {
    name: "calculate",
    description: "Deterministic arithmetic. Pass one expression using numbers, + - * / ( ) and % only.",
    parameters: {
      type: "object",
      properties: { expression: { type: "string", description: "Arithmetic expression, e.g. (200+8-(30+5))" } },
      required: ["expression"]
    }
  }
};

async function chat(messages, tools) {
  const response = await fetch(OLLAMA + "/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages,
      tools: tools?.length ? tools : undefined,
      ...(tools?.length && !messages.some(message => message.role === "tool") ? { tool_choice: "required" } : {}),
      temperature: 0,
      max_tokens: 1000
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`ollama ${response.status}`);
  const json = await response.json();
  if (process.env.FC_DEBUG) {
    console.error(JSON.stringify({
      tools: tools?.length || 0,
      hasToolMessage: messages.some(message => message.role === "tool"),
      finish: json.choices?.[0]?.finish_reason,
      toolCalls: json.choices?.[0]?.message?.tool_calls?.length || 0
    }));
  }
  return json;
}

function addUsage(total, usage) {
  if (!usage) return total;
  return {
    prompt_tokens: (total.prompt_tokens || 0) + (usage.prompt_tokens || 0),
    completion_tokens: (total.completion_tokens || 0) + (usage.completion_tokens || 0),
    total_tokens: (total.total_tokens || 0) + (usage.total_tokens || 0)
  };
}

async function runCondition(condition, question) {
  const started = Date.now();
  const knowledge = condition === "C" ? selectKnowledge(question.question, { limit: 4 }) : [];
  const system = condition === "C"
    ? TOOL_SYSTEM + "\n\n" + formatKnowledgePack(knowledge)
    : condition === "B" ? TOOL_SYSTEM : BASE_SYSTEM;
  const messages = [
    { role: "system", content: system },
    { role: "user", content: question.question }
  ];
  const tools = condition === "A" ? [] : [CALC_TOOL];
  const toolCalls = [];
  let usage = {};
  let answer = "";
  let error = null;

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const response = await chat(messages, tools);
      usage = addUsage(usage, response.usage);
      const message = response.choices?.[0]?.message || {};
      const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
      if (!calls.length) {
        answer = String(message.content || "");
        break;
      }
      messages.push({ role: "assistant", content: message.content || "", tool_calls: calls });
      for (const call of calls) {
        const name = call.function?.name || "";
        let args = {};
        try { args = JSON.parse(call.function?.arguments || "{}"); } catch { args = {}; }
        let result;
        if (name === "calculate" && typeof args.expression === "string") {
          try { result = { ok: true, ...evaluateExpression(args.expression) }; } catch (err) { result = { ok: false, error: String(err.message || err) }; }
        } else {
          result = { ok: false, error: `unknown tool ${name}` };
        }
        toolCalls.push({ round: round + 1, name, expression: args.expression ?? null, result });
        messages.push({ role: "tool", tool_call_id: call.id, name, content: JSON.stringify(result) });
      }
    }
    if (!answer) answer = "[NO_FINAL_ANSWER]";
  } catch (err) {
    error = err.name === "TimeoutError" ? "LOCAL_TIMEOUT" : String(err.message || err);
  }

  return {
    condition,
    id: question.id,
    tags: question.tags,
    question: question.question,
    expected: question.expected,
    requiredCaveats: question.requiredCaveats,
    forbidden: question.forbidden,
    expectedFormula: question.expectedFormula,
    knowledgeIds: knowledge.map(item => item.id),
    answer,
    toolCalls,
    usage,
    ms: Date.now() - started,
    error
  };
}

const results = [];
for (const question of questions) {
  for (const condition of CONDITIONS) {
    const result = await runCondition(condition, question);
    results.push(result);
    console.log(JSON.stringify({
      id: result.id,
      condition: result.condition,
      ms: result.ms,
      tokens: result.usage.total_tokens || 0,
      tools: result.toolCalls.map(call => call.expression),
      error: result.error,
      answer: result.answer.slice(0, 120).replace(/\n/g, " ")
    }));
    await writeFile(OUT, JSON.stringify({
      generatedAt: new Date().toISOString(),
      evidence: "REAL_MODEL_LOCAL",
      model: MODEL,
      note: "A=pure model; B=model+calculate; C=model+calculate+knowledge. New F1-F8 questions, not S1-S5.",
      results
    }, null, 2));
  }
}

const summary = {};
for (const condition of CONDITIONS) {
  const rows = results.filter(item => item.condition === condition);
  summary[condition] = {
    runs: rows.length,
    errors: rows.filter(item => item.error).length,
    tokens: rows.reduce((sum, item) => sum + (item.usage.total_tokens || 0), 0),
    ms: rows.reduce((sum, item) => sum + item.ms, 0),
    toolCalls: rows.reduce((sum, item) => sum + item.toolCalls.length, 0)
  };
}
console.log(JSON.stringify({ summary }, null, 2));
