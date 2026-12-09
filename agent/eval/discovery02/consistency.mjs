/*
 * agent/eval/discovery02/consistency.mjs — 报告/假设/资产索引一致性检查
 *
 * 不做什么（硬约束）：
 *   1. 只做文本与 JSON 的关键值/术语断言；不评价经济结论。
 *   2. 不把“字符串存在”当成完整审计；完整审计见 A/B/C 文件。
 *   3. 不修改任何文件，只输出 consistency.json 和终端汇总。
 */
import { readFile, writeFile } from "node:fs/promises";

const report = await readFile(new URL("./REPORT.md", import.meta.url), "utf8");
const hypotheses = await readFile(new URL("./research/hypotheses.md", import.meta.url), "utf8");
const assets = await readFile(new URL("./RESEARCH-ASSETS.md", import.meta.url), "utf8");
const companies = JSON.parse(await readFile(new URL("./companies.json", import.meta.url), "utf8"));
const scenarios = JSON.parse(await readFile(new URL("./scenarios.json", import.meta.url), "utf8"));
const closeout = JSON.parse(await readFile(new URL("./closeout.json", import.meta.url), "utf8"));

const crwv = companies.companies.CRWV.derived.balanceMetrics;
const nvda = companies.companies.NVDA.derived.balanceMetrics;
const msft = companies.companies.MSFT.derived.balanceMetrics;
const checks = [];
function check(id, ok, detail) {
  checks.push({ id, ok: Boolean(ok), detail });
}
function has(text, needle) { return text.includes(needle); }

check("companies-record-count", companies.calculations.length === 81, `calculations=${companies.calculations.length}`);
check("scenarios-count", scenarios.calculations.length === 62, `calculations=${scenarios.calculations.length}`);
check("closeout-findings", closeout.findings.length === 6, `findings=${closeout.findings.length}`);

check("crwv-net-debt", Math.round(crwv.leaseAdjustedNetDebt) === 62035, `value=${crwv.leaseAdjustedNetDebt}`);
check("crwv-net-debt-in-report", has(report, "62.035B"), "report 62.035B");
check("msft-net-debt", Math.round(msft.netDebt) === 41945, `value=${msft.netDebt}`);
check("msft-net-debt-in-report", has(report, "41.945B"), "report 41.945B");
check("nvda-net-cash", Math.round(nvda.netDebt) === -23220, `value=${nvda.netDebt}`);
check("nvda-net-cash-in-report", has(report, "−23.220B"), "report −23.220B");
check("msft-da", Math.round(companies.companies.MSFT.derived.ttm.da) === 42131, `value=${companies.companies.MSFT.derived.ttm.da}`);
check("msft-da-in-report", has(report, "12.16%"), "report 12.16%");
check("break-even", Math.abs(scenarios.crwvSteadyState.breakEvenLife - 12.97) < 0.01, `value=${scenarios.crwvSteadyState.breakEvenLife}`);
check("break-even-in-report", has(report, "12.97 年"), "report 12.97 年");
check("base-fcf-6y", Math.abs(scenarios.crwvSteadyState.baseScenarios[0].fcf + 4249.1667) < 0.01, `value=${scenarios.crwvSteadyState.baseScenarios[0].fcf}`);
check("base-fcf-in-report", has(report, "−4,249M"), "report −4,249M");
check("cash-gap", Math.round(closeout.summary.cashGapM) === 17957, `value=${closeout.summary.cashGapM}`);
check("cash-gap-in-report", has(report, "17.957B"), "report 17.957B");
check("noncash-gap", Math.round(closeout.summary.nonCashGapM) === 23093, `value=${closeout.summary.nonCashGapM}`);
check("noncash-gap-in-report", has(report, "23.093B"), "report 23.093B");
check("total-investment-range", closeout.summary.totalInvestmentRangeM[0] === 46256, `range=${closeout.summary.totalInvestmentRangeM}`);

check("h1a-h1b", has(hypotheses, "H1a") && has(hypotheses, "H1b"), "hypotheses H1a/H1b");
check("da-after-margin", has(hypotheses, "13.7%") && has(report, "13.65%"), "D&A-after margin");
check("nvda-upper-bound", has(report, "上界") && has(report, "23.2B"), "NVDA upper bound");
check("assets-count", has(assets, "81 条记录") && has(assets, "62"), "assets counts");
check("assets-msft-debt", has(assets, "35,481"), "assets MSFT carrying debt");

const stale = [
  ["gross-margin-close", "毛利率接近（66.8%"],
  ["old-msft-net-debt", "119.438B"],
  ["old-nvda-net-debt", "16.417B"],
  ["old-break-even", "15.5 年；收入 +50%"],
  ["old-capex-gap-only", "资金缺口 **−41.05B**；2025 同期 11.2% / −11.91B"]
];
for (const [id, needle] of stale) {
  check(`stale-${id}`, !has(report, needle), `absent: ${needle}`);
}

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
