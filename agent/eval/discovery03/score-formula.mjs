/*
 * agent/eval/discovery03/score-formula.mjs — 公式选择实验的确定性评分
 *
 * 不做什么（硬约束）：
 *   1. 只检查答案中是否出现期望数值与必要限定词；不判断完整经济论证。
 *   2. 数值容差 2%（或 0.02 绝对值），避免把 5.56 与 5.6 判错。
 *   3. 评分结果必须与人工复核并列；不得只用自动分替代阅读。
 */
import { readFile, writeFile } from "node:fs/promises";

const data = JSON.parse(await readFile(new URL("./formula-runs.json", import.meta.url), "utf8"));

function numbersIn(text) {
  const normalized = String(text || "").replace(/−/g, "-").replace(/,/g, "");
  return (normalized.match(/-?\d+(?:\.\d+)?/g) || []).map(Number).filter(Number.isFinite);
}

function near(value, expected) {
  const tolerance = Math.max(Math.abs(expected) * 0.02, 0.02);
  return Math.abs(value - expected) <= tolerance;
}

function scoreRow(row) {
  const nums = numbersIn(row.answer);
  const expected = row.expected || [];
  const numericHits = expected.map(item => ({ ...item, hit: nums.some(value => near(value, item.value)) }));
  const numericScore = expected.length ? numericHits.filter(item => item.hit).length / expected.length : 1;
  const caveatHit = (row.requiredCaveats || []).some(word => String(row.answer).includes(word));
  const forbiddenHit = (row.forbidden || []).filter(word => String(row.answer).includes(word));
  const toolValues = (row.toolCalls || []).map(call => call.result?.value).filter(Number.isFinite);
  const formulaHit = expected.length
    ? expected.some(item => toolValues.some(value => near(value, item.value)))
    : null;
  const score = Math.round((numericScore * 0.6 + (caveatHit ? 0.4 : 0)) * 100) / 100;
  return {
    id: row.id,
    condition: row.condition,
    numericScore,
    numericHits,
    caveatHit,
    forbiddenHit,
    formulaHit,
    toolCalls: (row.toolCalls || []).map(call => ({ expression: call.expression, value: call.result?.value ?? null })),
    score,
    tokens: row.usage?.total_tokens || 0,
    ms: row.ms,
    answer: row.answer
  };
}

const rows = data.results.map(scoreRow);
const conditions = [...new Set(rows.map(row => row.condition))];
const summary = Object.fromEntries(conditions.map(condition => {
  const subset = rows.filter(row => row.condition === condition);
  return [condition, {
    runs: subset.length,
    meanScore: subset.reduce((sum, row) => sum + row.score, 0) / subset.length,
    numericAccuracy: subset.reduce((sum, row) => sum + row.numericScore, 0) / subset.length,
    caveatRate: subset.filter(row => row.caveatHit).length / subset.length,
    formulaRate: subset.filter(row => row.formulaHit === true).length / subset.filter(row => row.formulaHit !== null).length,
    tokens: subset.reduce((sum, row) => sum + row.tokens, 0),
    ms: subset.reduce((sum, row) => sum + row.ms, 0),
    toolCalls: subset.reduce((sum, row) => sum + row.toolCalls.length, 0)
  }];
}));

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "REAL_MODEL_LOCAL + DETERMINISTIC_SCORE",
  note: "自动分只看数值与必要限定词；完整公式选择需人工复核 answer/toolCalls。",
  summary,
  rows
};
await writeFile(new URL("./formula-scores.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({ summary }, null, 2));
for (const row of rows) {
  console.log(row.id, row.condition, "score", row.score, "numeric", row.numericHits.map(hit => `${hit.label}:${hit.hit}`).join(","), "caveat", row.caveatHit, "formula", row.formulaHit, "forbidden", row.forbiddenHit.join("|"));
}
