/*
 * agent/eval/discovery03/knowledge.mjs — 结构化经济知识的选择与注入
 *
 * 不做什么（硬约束）：
 *   1. 不建向量库/知识图谱/长期记忆；只用关键词检索 + 结构化记录。
 *   2. 不把单一企业经验写成普遍规律；每条记录保留 scope 与 uncertainty。
 *   3. 不让知识覆盖数据：知识包只提供方法/陷阱，不提供答案数字。
 */
import { readFile, writeFile } from "node:fs/promises";

const source = JSON.parse(await readFile(new URL("./knowledge/records.json", import.meta.url), "utf8"));
export const allRecords = source.records;

function normalize(text) {
  return String(text || "").toLowerCase();
}

function scoreRecord(record, question) {
  const text = normalize(question);
  let score = 0;
  for (const tag of record.tags || []) {
    const token = normalize(tag);
    if (token && text.includes(token)) score += token.length >= 3 ? 3 : 2;
  }
  for (const word of normalize(record.title).split(/[^\p{L}\p{N}]+/u)) {
    if (word.length >= 2 && text.includes(word)) score += 1;
  }
  return score;
}

export function selectKnowledge(question, { limit = 4 } = {}) {
  const ranked = allRecords
    .map(record => ({ record, score: scoreRecord(record, question) }))
    .sort((a, b) => b.score - a.score);
  const hits = ranked.filter(item => item.score > 0).slice(0, limit).map(item => item.record);
  if (hits.length) return hits;
  return allRecords.slice(0, Math.min(limit, 3));
}

export function formatKnowledgePack(records) {
  const lines = [
    "ECONOMIC RESEARCH KNOWLEDGE (project-verified methods, not answers; apply only when relevant; data always wins):"
  ];
  for (const record of records) {
    lines.push(`\n[${record.id}] ${record.title}`);
    lines.push(`- definition: ${record.definition}`);
    lines.push(`- method: ${(record.method || []).join(" ")}`);
    lines.push(`- common errors: ${(record.errors || []).join(" ")}`);
    lines.push(`- counterexample: ${(record.counterexamples || [])[0] || ""}`);
    lines.push(`- open uncertainty: ${(record.uncertainty || []).join("; ")}`);
  }
  return lines.join("\n");
}

export function knowledgePackFor(question, options = {}) {
  return formatKnowledgePack(selectKnowledge(question, options));
}

if (process.argv[1] && process.argv[1].endsWith("knowledge.mjs")) {
  const question = process.argv.slice(2).join(" ") || "RPO 覆盖年限与净债务";
  const pack = knowledgePackFor(question);
  console.log(pack);
  await writeFile(new URL("./knowledge/last-pack.md", import.meta.url), pack + "\n");
}
