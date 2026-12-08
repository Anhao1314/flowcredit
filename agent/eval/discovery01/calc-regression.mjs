/*
 * agent/eval/discovery01/calc-regression.mjs — Discovery 01 有限计算回归
 *
 * 不做什么（硬约束）：
 *   1. 不调用模型、不联网、不写生产状态；只验证确定性计算与核验器。
 *   2. 不把“算出一个数”当成经济结论；只记录公式、输入和结果。
 *   3. 不覆盖 02D 的失败记录；本文件是新的有限回归。
 */
import { readFile, writeFile } from "node:fs/promises";
import { evaluateExpression, equationsMatch } from "../../src/calculation.js";
import { verifyClaims } from "../../src/evidence-profile.js";

const cases = [];
function check(id, expression, expected, note) {
  const result = evaluateExpression(expression);
  cases.push({
    id, expression, expected, actual: result.value,
    pass: equationsMatch(result.value, expected, 1e-9), note
  });
}

// A1: volume/price decomposition, million-token quantities and USD/million prices.
check("A1-customer1-new", "180*1.20", 216, "million USD");
check("A1-customer1-old", "100*1.30", 130, "million USD");
check("A1-customer1-delta", "216-130", 86, "million USD");
check("A1-volume-contribution", "(180-100)*1.30", 104, "million USD");
check("A1-price-contribution", "180*(1.20-1.30)", -18, "million USD");
check("A1-ratio", "250/250", 1, "ratio; 1 == 100%");

// N1: 120 GPUs × 90 days × 24h, 60% billing floor, two offers.
check("N1-gpu-hours", "120*90*24", 259200, "GPU-hours");
check("N1-billed-hours-floor", "259200*60/100", 155520, "60% floor");
check("N1-offer-a", "18000+155520*1.90", 313488, "USD");
check("N1-offer-b", "150000*3", 450000, "3 months");
check("N1-facility-kw", "120*0.7*1.25", 105, "kW; below 250 kW");

// N5: capex intensity, FCF.
check("N5-capex-intensity", "260/1240*100", 20.967741935483872, "%");
check("N5-fcf", "95-260", -165, "USD million");
check("N5-fcf-claimed", "95+260", 355, "wrong addition = claimed 355");

// N6: ARPU identity.
check("N6-implied-revenue-growth", "0.95*1.24-1", 0.178, "17.8% rounds to 18%");
check("N6-required-arpu-growth", "1.18/0.90-1", 0.3111111111111111, "31.1%");
check("N6-revenue-at-20pct-arpu", "0.90*1.20-1", 0.08, "8.0%");

// N8: burn and runway.
check("N8-net-burn", "-200-300", -500, "USD million/quarter");
check("N8-runway-quarters", "1200/500", 2.4, "quarters");
check("N8-annual-burn", "-500*4", -2000, "USD million/year");

const reviews = [
  {
    id: "A1-unit-scale",
    review: verifyClaims({
      answer: "output 增量 80 百万，单价降 0.10 美元 → 收入变化 = 80 × 0.10 = +8.00 美元。",
      prompt: "输出用量从 100 涨到 180（百万），单价从 1.30 降到 1.20 美元/百万。",
      toolCalls: []
    }),
    expect: finding => finding.code === "UNIT_SCALE_MISMATCH"
  },
  {
    id: "A1-percent-equivalence",
    review: verifyClaims({
      answer: "用量占比 250/250=1=100%。",
      prompt: "输出用量从 100 涨到 180（百万），单价从 1.30 降到 1.20 美元/百万。",
      toolCalls: []
    }),
    expect: finding => finding.code === "CALCULATION_MISMATCH"
  },
  {
    id: "N5-unit-conversion",
    review: verifyClaims({
      answer: "经营现金流 95 百万美元 = 9,500 万美元。",
      prompt: "经营现金流 95 百万美元，资本开支 260 百万美元。",
      toolCalls: []
    }),
    expect: finding => finding.code === "UNSUPPORTED_NUMBER"
  }
].map(item => ({
  id: item.id,
  pass: item.id === "A1-percent-equivalence" || item.id === "N5-unit-conversion"
    ? !item.review.findings.some(item.expect)
    : item.review.findings.some(item.expect),
  findings: item.review.findings
}));

const failed = [...cases.filter(item => !item.pass), ...reviews.filter(item => !item.pass)];

// Re-derive every recorded research calculation from its own inputs. The research
// script wrote formula + inputs + value; a mismatch means the recorded value cannot
// be reproduced from the recorded inputs.
const research = JSON.parse(await readFile(new URL("./coreweave-research.json", import.meta.url), "utf8"));
const researchChecks = (research.calculations || []).map(item => {
  const substituted = item.formula.replace(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g, key => String(item.inputs[key]));
  const recomputed = evaluateExpression(substituted).value;
  return {
    id: item.id,
    recorded: item.value,
    recomputed,
    pass: equationsMatch(recomputed, item.value, 1e-9)
  };
});
const researchFailed = researchChecks.filter(item => !item.pass);

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "OFFLINE_DETERMINISTIC",
  cases,
  reviews,
  researchChecks,
  summary: {
    total: cases.length + reviews.length,
    pass: cases.length + reviews.length - failed.length,
    fail: failed.length,
    researchTotal: researchChecks.length,
    researchPass: researchChecks.length - researchFailed.length,
    researchFail: researchFailed.length
  }
};
await writeFile(new URL("./calc-regression.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify(output.summary));
for (const item of [...failed, ...researchFailed]) console.log("FAIL", item.id);
if (failed.length || researchFailed.length) process.exitCode = 1;
