/*
 * agent/eval/discovery03/consistency.mjs — 报告/数据/案例一致性检查
 *
 * 不做什么（硬约束）：
 *   1. 只做关键值/术语断言；不评价经济结论。
 *   2. 不把字符串存在当成完整审计；独立评分见 Agent C。
 *   3. 不修改任何文件，只输出 consistency.json。
 */
import { readFile, writeFile } from "node:fs/promises";

const report = await readFile(new URL("./REPORT.md", import.meta.url), "utf8");
const assets = await readFile(new URL("./RESEARCH-ASSETS.md", import.meta.url), "utf8");
const knowledge = JSON.parse(await readFile(new URL("./knowledge/records.json", import.meta.url), "utf8"));
const formula = JSON.parse(await readFile(new URL("./formula-runs.json", import.meta.url), "utf8"));
const formulaV2 = JSON.parse(await readFile(new URL("./formula-runs-v2b.json", import.meta.url), "utf8"));
const on = JSON.parse(await readFile(new URL("./flowcredit-knowledge-on.json", import.meta.url), "utf8"));
const off = JSON.parse(await readFile(new URL("./flowcredit-knowledge-off.json", import.meta.url), "utf8"));
const efficiency = JSON.parse(await readFile(new URL("./efficiency.json", import.meta.url), "utf8"));
const caseData = JSON.parse(await readFile(new URL("./case/unit-economics.json", import.meta.url), "utf8"));

const checks = [];
function check(id, ok, detail) { checks.push({ id, ok: Boolean(ok), detail }); }
function has(text, needle) { return text.includes(needle); }

check("knowledge-records", knowledge.records.length === 10, `records=${knowledge.records.length}`);
check("formula-runs", formula.results.length === 24, `results=${formula.results.length}`);
check("formula-v2", formulaV2.results.length === 4, `results=${formulaV2.results.length}`);
check("flowcredit-on", on.results.length === 4, `results=${on.results.length}`);
check("flowcredit-off", off.results.length === 4, `results=${off.results.length}`);

const formulaMeans = Object.fromEntries(efficiency.formula.conditions.map(row => [row.condition, row.mean]));
check("mean-A", formulaMeans.A === 0.595, `A=${formulaMeans.A}`);
check("mean-B", formulaMeans.B === 0.631, `B=${formulaMeans.B}`);
check("mean-C", formulaMeans.C_v1 === 0.664, `C=${formulaMeans.C_v1}`);
check("mean-C-v2", efficiency.formula.cV2Subset.mean === 0.665, `Cv2=${efficiency.formula.cV2Subset.mean}`);
check("report-means", has(report, "0.595") && has(report, "0.631") && has(report, "0.664") && has(report, "0.665"), "report means");

const onCalc = on.results.reduce((sum, row) => sum + (row.toolCalls || []).filter(call => call.name === "calculate").length, 0);
const offCalc = off.results.reduce((sum, row) => sum + (row.toolCalls || []).filter(call => call.name === "calculate").length, 0);
check("on-calculate-zero", onCalc === 0, `on=${onCalc}`);
check("off-calculate-five", offCalc === 5, `off=${offCalc}`);
check("report-tool-gap", has(report, "0 次 `calculate`") && has(report, "5 次 `calculate`"), "report tool gap");

const breakEven = caseData.rows.map(row => Math.round(row.breakEvenTps));
check("case-break-even", JSON.stringify(breakEven) === JSON.stringify([2032, 1287, 3736]), `values=${breakEven}`);
check("case-required-util", caseData.rows.map(row => Math.round(row.requiredUtilizationAtBenchmark)).join(",") === "68,43,125", "42.9/67.7/124.5 rounding");
check("report-case-values", has(report, "1,287") && has(report, "2,032") && has(report, "3,736"), "report break-even values");
check("report-case-margins", has(report, "+14.2%") && has(report, "−35.5%") && has(report, "−149.1%"), "report margins");
check("report-cash-gap", has(report, "17.957B") && has(report, "23.093B"), "cash vs non-cash gap");
check("report-nvda-bound", has(report, "23.220B 是**上界**"), "NVDA upper bound");
check("assets-records", has(assets, "10 条") && has(assets, "FC_ECONOMIC_KNOWLEDGE=on"), "assets knowledge");

const judgments = ["ECONOMIC_KNOWLEDGE_REUSE", "FORMULA_SELECTION", "AI_NATIVE_DATA_COVERAGE", "ECONOMIC_REASONING", "AUTONOMOUS_RESEARCH", "RESEARCH_EFFICIENCY", "AGENT_INCREMENTAL_VALUE"];
for (const name of judgments) check(`judgment-${name}`, has(report, name), name);

const stale = [
  ["knowledge-always-on", "知识始终开启"],
  ["knowledge-proven", "知识已被证明有效"],
  ["deepseek-cost-known", "DeepSeek 的真实推理成本为"],
  ["utilization-known", "生产利用率已知"]
];
for (const [id, needle] of stale) check(`stale-${id}`, !has(report, needle), `absent: ${needle}`);

const failed = checks.filter(item => !item.ok);
const output = {
  generatedAt: new Date().toISOString(),
  evidence: "OFFLINE_TEXT_CHECK",
  checked: checks.length,
  passed: checks.length - failed.length,
  failed: failed.length,
  checks,
  ...(failed.length ? { failures: failed } : {})
};
await writeFile(new URL("./consistency.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({ checked: output.checked, passed: output.passed, failed: output.failed }));
for (const item of failed) console.log("FAIL", item.id, item.detail);
if (failed.length) process.exitCode = 1;
