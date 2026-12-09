/*
 * agent/eval/discovery02/efficiency.mjs — Agent 经济效率续研
 *
 * 不做什么（硬约束）：
 *   1. 不以 token 数或工具调用数作为产出单位；产出单位是“合格研究答案”。
 *   2. 不把本地模型边际价格为零写成“零商业价值”；付费价值未观测 = UNKNOWN。
 *   3. 不把静态 prompt 估算当成精确计量；标注 ESTIMATE 与上限/下限。
 *   4. 不覆盖 Discovery 01 的效率数据；本文件只追加 Discovery 02 条件。
 */
import { readFile, writeFile } from "node:fs/promises";
import { evaluateExpression } from "../../src/calculation.js";

const self = JSON.parse(await readFile(new URL("./self-research.json", import.meta.url), "utf8"));
const STATIC_BASELINE = 7_101; // observed once: self-contained smoke test, 23 tool schemas, no tool call

const qualification = {
  "S2-nvda-datacenter-mix": { score: 1.0, label: "qualified", reason: "54.72% correct, calculate-backed, correct evidence boundary" },
  "S1-rpo-multiple": { score: 0.5, label: "partial", reason: "correctly says not coverage years; numeric answer blocked because the model chose 132.3/3.661 instead of 47.628/14.644" },
  "S3-crwv-net-debt": { score: 0.5, label: "partial", reason: "correctly says restricted cash is unusable; numeric answer blocked because the model subtracted restricted cash" },
  "S4-msft-segment-margin": { score: 0, label: "failed", reason: "no calculate call; 69.3% is arithmetically wrong (68.9%); second value redacted" },
  "S5-cross-company-capex": { score: 0, label: "failed", reason: "only Microsoft looked up; no three-company comparison, no period alignment" }
};

const calculations = [];
function calc(id, formula, inputs, unit, note, evidence = "DERIVED") {
  const substituted = formula.replace(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g, key => {
    if (!Object.hasOwn(inputs, key)) throw new Error(`missing input ${key} for ${id}`);
    return String(inputs[key]);
  });
  const result = evaluateExpression(substituted);
  calculations.push({ id, formula, inputs, value: result.value, unit, note, evidence });
  return result.value;
}

const rows = self.results.map(item => {
  const q = qualification[item.id];
  const prompt = item.usage?.prompt_tokens || 0;
  const completion = item.usage?.completion_tokens || 0;
  const total = item.usage?.total_tokens || 0;
  const estimatedCalls = Math.max(1, Math.round(prompt / STATIC_BASELINE));
  const staticTokens = estimatedCalls * STATIC_BASELINE;
  return {
    id: item.id,
    ok: item.ok,
    ms: item.ms,
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: total,
    toolCalls: item.toolCalls?.length || 0,
    calculateCalls: (item.toolCalls || []).filter(call => call.name === "calculate").length,
    estimatedModelCalls: estimatedCalls,
    estimatedStaticTokens: staticTokens,
    estimatedToolPayloadTokens: Math.max(0, prompt - staticTokens),
    score: q.score,
    label: q.label,
    reason: q.reason
  };
});

const totalTokens = rows.reduce((sum, row) => sum + row.totalTokens, 0);
const totalPrompt = rows.reduce((sum, row) => sum + row.promptTokens, 0);
const totalCompletion = rows.reduce((sum, row) => sum + row.completionTokens, 0);
const totalMs = rows.reduce((sum, row) => sum + row.ms, 0);
const qualified = rows.filter(row => row.score === 1).length;
const partial = rows.filter(row => row.score > 0 && row.score < 1).length;
const failed = rows.filter(row => row.score === 0).length;
const equivalentOutput = rows.reduce((sum, row) => sum + row.score, 0);
const failedTokens = rows.filter(row => row.score === 0).reduce((sum, row) => sum + row.totalTokens, 0);
const partialTokens = rows.filter(row => row.score > 0 && row.score < 1).reduce((sum, row) => sum + row.totalTokens, 0);
const qualifiedTokens = rows.filter(row => row.score === 1).reduce((sum, row) => sum + row.totalTokens, 0);

const processed = {
  totalTokens,
  totalPrompt,
  totalCompletion,
  totalMs,
  tasks: rows.length,
  qualified,
  partial,
  failed,
  equivalentOutput,
  tokensPerQualified: calc("tokens_per_qualified_output", "total / q", { total: totalTokens, q: qualified }, "tokens/output", "all tokens / fully qualified outputs"),
  tokensPerEquivalent: calc("tokens_per_equivalent_output", "total / eq", { total: totalTokens, eq: equivalentOutput }, "tokens/equivalent", "all tokens / (qualified + 0.5 x partial)"),
  failedTokenSharePct: calc("failed_token_share_pct", "failed / total * 100", { failed: failedTokens, total: totalTokens }, "%", "tokens spent on answers scoring 0"),
  partialTokenSharePct: calc("partial_token_share_pct", "partial / total * 100", { partial: partialTokens, total: totalTokens }, "%", "tokens spent on partial answers"),
  qualifiedTokenSharePct: calc("qualified_token_share_pct", "qualified / total * 100", { qualified: qualifiedTokens, total: totalTokens }, "%", "tokens spent on the one fully qualified answer"),
  staticShareOfPromptPct: calc("static_share_of_prompt_pct", "static / prompt * 100", { static: rows.reduce((sum, row) => sum + row.estimatedStaticTokens, 0), prompt: totalPrompt }, "%", "ESTIMATE: static baseline x estimated calls / prompt tokens"),
  completionPerQualified: calc("completion_tokens_per_qualified", "completion / q", { completion: totalCompletion, q: qualified }, "tokens/output", "completion tokens / qualified output")
};

const historical = {
  source: "../discovery01/agent-efficiency.json",
  note: "Discovery 01 的 A/B/C/M 条件；与 Discovery 02 的单条件对话实验不可直接相除。",
  c1TokensPerCorrectVsA: 16.7,
  c1TokensPerCorrectVsM: 7.6,
  promptSharePct: 91.7
};

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "REAL_MODEL_LOCAL + OBSERVED_USAGE + ESTIMATE_CONTEXT",
  unitOfOutput: "qualified research answer; partial = 0.5, failed = 0",
  qualification,
  rows,
  processed,
  historical,
  observed: {
    tokens: totalTokens,
    completionTokens: totalCompletion,
    wallMs: totalMs,
    toolCalls: rows.reduce((sum, row) => sum + row.toolCalls, 0),
    calculateCalls: rows.reduce((sum, row) => sum + row.calculateCalls, 0),
    qualifiedOutputs: qualified,
    partialOutputs: partial
  },
  unobserved: [
    "Paid-user willingness to pay: no payment, contract, or invoice evidence.",
    "Vendor cost: local Ollama has zero marginal vendor price; electricity/hardware/labor are not measured.",
    "Human review time and downstream decision value.",
    "Tool payload token split: estimated from a 7,101-token static baseline, not instrumented per call.",
    "Research quality beyond the five-task rubric; no independent human scorer."
  ],
  limitations: [
    "Five tasks is a small sample; token ratios are descriptive, not a universal efficiency law.",
    "The static baseline was measured once; prompt caching or schema changes would change the estimate.",
    "Partial credit (0.5) is a judgment, not a measurement; the report must show the rubric.",
    "Wall time includes model latency and tool execution; it is not billing time."
  ]
};
await writeFile(new URL("./efficiency.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({ processed, rows: rows.map(row => ({ id: row.id, score: row.score, tokens: row.totalTokens, ms: row.ms, calls: row.estimatedModelCalls })) }, null, 2));
