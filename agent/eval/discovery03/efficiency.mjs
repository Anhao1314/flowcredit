/*
 * agent/eval/discovery03/efficiency.mjs — 质量、资源消耗与增量价值
 *
 * 不做什么（硬约束）：
 *   1. 不以 token 数或工具调用数作为产出；产出单位是独立评分的公式题得分/合格研究答案。
 *   2. 不把单样本差异写成稳定效应；明确标注 1 次采样。
 *   3. 不用自动分替代 Agent C 的人工评分；两套并列。
 */
import { readFile, writeFile } from "node:fs/promises";
import { evaluateExpression } from "../../src/calculation.js";

const formula = JSON.parse(await readFile(new URL("./formula-runs.json", import.meta.url), "utf8"));
const on = JSON.parse(await readFile(new URL("./flowcredit-knowledge-on.json", import.meta.url), "utf8"));
const off = JSON.parse(await readFile(new URL("./flowcredit-knowledge-off.json", import.meta.url), "utf8"));

// Agent C independent scores (research/agent-c-scoring.md), 0-1 per question.
const cScores = {
  A: { mean: 0.595, tokens: 5579, ms: 185572, runs: 8 },
  B: { mean: 0.631, tokens: 10226, ms: 97299, runs: 8 },
  C_v1: { mean: 0.664, tokens: 26188, ms: 129518, runs: 8 },
  C_v2_subset: { mean: 0.665, tokens: 16696, ms: 93418, runs: 4 }
};

const flowScores = {
  on: { total: 1.5, perTask: { "F1-rpo": 0.5, "F2-net-debt": 0.5, "F6-maintenance": 0.5, "F8-token": 0 } },
  off: { total: 0.75, perTask: { "F1-rpo": 0.5, "F2-net-debt": 0, "F6-maintenance": 0.25, "F8-token": 0 } }
};

const calculations = [];
function calc(id, formulaText, inputs, unit, note, evidence = "DERIVED") {
  const substituted = formulaText.replace(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g, key => {
    if (!Object.hasOwn(inputs, key)) throw new Error(`missing input ${key} for ${id}`);
    return String(inputs[key]);
  });
  const result = evaluateExpression(substituted);
  calculations.push({ id, formula: formulaText, inputs, value: result.value, unit, note, evidence });
  return result.value;
}

const formulaConditions = { A: cScores.A, B: cScores.B, C_v1: cScores.C_v1 };
const formulaTable = Object.entries(formulaConditions).map(([condition, row]) => ({
  condition,
  ...row,
  tokensPerPoint: calc(`formula_tokens_per_point_${condition}`, "tokens / (mean * runs)", { tokens: row.tokens, mean: row.mean, runs: row.runs }, "tokens/score-point", "tokens per 0.01? no: tokens per 1.0 score point across 8 questions"),
  tokensPerRun: calc(`formula_tokens_per_run_${condition}`, "tokens / runs", { tokens: row.tokens, runs: row.runs }, "tokens/run", "tokens per question")
}));
const formulaV2Summary = {
  ...cScores.C_v2_subset,
  tokensPerPoint: calc("formula_tokens_per_point_C_v2", "tokens / (mean * runs)", { tokens: cScores.C_v2_subset.tokens, mean: cScores.C_v2_subset.mean, runs: cScores.C_v2_subset.runs }, "tokens/score-point", "C v2 subset; not directly comparable to 8-question runs")
};

const flowTable = [
  { condition: "knowledge-on", ...flowScores.on, tokens: on.results.reduce((s, r) => s + (r.usage?.total_tokens || 0), 0), promptTokens: on.results.reduce((s, r) => s + (r.usage?.prompt_tokens || 0), 0), ms: on.results.reduce((s, r) => s + r.ms, 0), toolCalls: on.results.reduce((s, r) => s + (r.toolCalls?.length || 0), 0), calculateCalls: on.results.reduce((s, r) => s + (r.toolCalls || []).filter(c => c.name === "calculate").length, 0) },
  { condition: "knowledge-off", ...flowScores.off, tokens: off.results.reduce((s, r) => s + (r.usage?.total_tokens || 0), 0), promptTokens: off.results.reduce((s, r) => s + (r.usage?.prompt_tokens || 0), 0), ms: off.results.reduce((s, r) => s + r.ms, 0), toolCalls: off.results.reduce((s, r) => s + (r.toolCalls?.length || 0), 0), calculateCalls: off.results.reduce((s, r) => s + (r.toolCalls || []).filter(c => c.name === "calculate").length, 0) }
].map(row => ({
  ...row,
  tokensPerPoint: calc(`flow_tokens_per_point_${row.condition}`, "tokens / total", { tokens: row.tokens, total: row.total }, "tokens/score-point", "tokens per 1.0 research-quality point across 4 tasks")
}));

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "REAL_MODEL_LOCAL + INDEPENDENT_SCORE + OBSERVED_USAGE",
  formula: {
    scoringSource: "research/agent-c-scoring.md (independent rubric; single sample per cell)",
    autoScoringSource: "formula-scores.json (numeric/caveat only; not the primary score)",
    conditions: formulaTable,
    cV2Subset: formulaV2Summary,
    notes: [
      "A/B/C means differ by <0.07; C vs B +0.033 at 2.56x tokens.",
      "A's F1/F8 answers hit the 1000 completion-token cap; A's low score is partly a budget effect.",
      "C v1->v2 subset +0.24 is one-question (F2) improvement; F6 got worse.",
      "Single sample per cell; no stable effect can be claimed."
    ]
  },
  flowcredit: {
    scoring: "manual rubric: F1 0.5, F2 0.5, F6 0.5, F8 0 on; off: F1 0.5, F2 0, F6 0.25, F8 0",
    conditions: flowTable,
    notes: [
      "Knowledge-on used 0 calculate calls; knowledge-off used 5. The on answers therefore left several numbers [未核实].",
      "Knowledge-on improved F2 written formula and F6 maintenance/PPE, but did not deliver computed numbers.",
      "Single sample; tool-use difference could be sampling noise, prompt effect, or knowledge crowding-out; requires repeat."
    ]
  },
  calculations,
  limitations: [
    "4B local model, 8 formula questions, 4 FlowCredit tasks; not a benchmark.",
    "Agent C scores are human judgments with a stated rubric, not repeated measurements.",
    "Token counts include tool rounds; they are not vendor billing.",
    "No paid model comparison; no external validation."
  ]
};
await writeFile(new URL("./efficiency.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({
  formula: formulaTable.map(row => ({ condition: row.condition, mean: row.mean, tokens: row.tokens, tokensPerPoint: Number(row.tokensPerPoint.toFixed(0)) })),
  formulaV2: { mean: formulaV2Summary.mean, tokens: formulaV2Summary.tokens, tokensPerPoint: Number(formulaV2Summary.tokensPerPoint.toFixed(0)) },
  flowcredit: flowTable.map(row => ({ condition: row.condition, total: row.total, tokens: row.tokens, toolCalls: row.toolCalls, calculateCalls: row.calculateCalls, tokensPerPoint: Number(row.tokensPerPoint.toFixed(0)) }))
}, null, 2));
