/*
 * agent/eval/discovery01/audit-facts.mjs — 事实层独立核对
 *
 * 不做什么（硬约束）：
 *   1. 只读 SEC 公开 companyfacts；不抓取受限数据、不调用付费 API。
 *   2. 只核对“记录的事实是否与 SEC 原始载荷一致”，不评价经济解释。
 *   3. 任一 fact 的 concept/period/form/filed/value 不一致即 fail-closed 报错。
 */
import { readFile, writeFile } from "node:fs/promises";

const UA = "FlowCredit research contact@flowcredit.local";
const CIK = "0001769628";
const source = await (await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${CIK}.json`, {
  headers: { "User-Agent": UA, Accept: "application/json" }
})).json();
const gaap = source.facts?.["us-gaap"] || {};
const recorded = JSON.parse(await readFile(new URL("./coreweave-research.json", import.meta.url), "utf8"));

const checks = [];
for (const [group, facts] of Object.entries(recorded.facts || {})) {
  for (const [key, fact] of Object.entries(facts)) {
    const rows = gaap[fact.concept]?.units?.USD || [];
    const match = rows.find(row =>
      row.end === fact.end &&
      (fact.start == null ? row.start == null : row.start === fact.start) &&
      row.form === fact.form &&
      row.filed === fact.filed &&
      Number(row.val) === Number(fact.val)
    );
    checks.push({
      group, key, concept: fact.concept, start: fact.start ?? null, end: fact.end,
      form: fact.form, filed: fact.filed, value: fact.val,
      status: match ? "match" : "mismatch",
      ...(match ? {} : { candidates: rows.filter(r => r.end === fact.end).slice(-4).map(r => ({ start: r.start ?? null, form: r.form, filed: r.filed, val: r.val })) })
    });
  }
}

const failures = checks.filter(item => item.status !== "match");
const output = {
  generatedAt: new Date().toISOString(),
  evidence: "PUBLIC_DOCUMENTED",
  sourceUrl: `https://data.sec.gov/api/xbrl/companyfacts/CIK${CIK}.json`,
  checked: checks.length,
  matched: checks.length - failures.length,
  failed: failures.length,
  checks,
  ...(failures.length ? { failures } : {})
};
await writeFile(new URL("./audit-facts.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({ checked: output.checked, matched: output.matched, failed: output.failed }));
for (const item of failures) console.log("MISMATCH", item.group, item.key, item.concept, item.end, item.value);
if (failures.length) process.exitCode = 1;