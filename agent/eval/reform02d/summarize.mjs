/*
 * agent/eval/reform02d/summarize.mjs — 只读汇总 02D 原始运行记录
 *
 * 不做什么（硬约束）：
 *   1. 不重新运行模型、不修改原始 JSON、不评分正确性；只汇总状态/成本/投递字段。
 *   2. 不把 ok:true 当成正确；正确性由独立评分文件给出。
 *   3. 不跨证据等级比较；每个文件自己声明模型/确定性等级。
 */
import { readFile } from "node:fs/promises";

const files = process.argv.slice(2);
if (!files.length) {
  console.error("usage: node summarize.mjs runs-c0.json runs-c1.json");
  process.exit(2);
}

function stats(rows, key) {
  const values = rows.map(row => row[key]).filter(Boolean);
  const ok = values.filter(value => value.ok === true).length;
  const totalTokens = values.reduce((sum, value) => sum + (value.usage?.total_tokens ?? 0), 0);
  const totalMs = values.reduce((sum, value) => sum + (value.ms ?? 0), 0);
  const tools = values.reduce((sum, value) => sum + (value.toolCalls?.length ?? 0), 0);
  const repairs = values.filter(value => value.repair?.attempted).length;
  const accepted = values.filter(value => value.repair?.accepted).length;
  const deliveries = {};
  for (const value of values) {
    const mode = value.delivery?.mode || "none";
    deliveries[mode] = (deliveries[mode] || 0) + 1;
  }
  return { n: values.length, ok, totalTokens, totalMs, tools, repairs, accepted, deliveries };
}

for (const file of files) {
  const data = JSON.parse(await readFile(file, "utf8"));
  const rows = data.runs || [];
  console.log(`\n## ${file}`);
  console.log(`commit=${data.commit || "-"} evidence=${data.evidence || "-"} rows=${rows.length} model=${data.model || "-"}`);
  for (const key of ["A", "B", "C", "M"]) {
    const value = stats(rows, key);
    console.log(`${key}: n=${value.n} ok=${value.ok} tokens=${value.totalTokens} ms=${value.totalMs} tools=${value.tools} repair=${value.repairs}/${value.accepted} delivery=${JSON.stringify(value.deliveries)}`);
  }
  for (const row of rows) {
    const c = row.C || {};
    console.log(`- ${row.id}: C ok=${c.ok} code=${c.code || "-"} mode=${c.delivery?.mode || "-"} repair=${c.repair ? `${c.repair.attempted}/${c.repair.accepted}` : "-"} ms=${c.ms ?? "-"} tokens=${c.usage?.total_tokens ?? "-"}`);
  }
}
