/*
 * test/economic-knowledge.test.js — 经济知识选择与 prompt 注入
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只测纯函数与 prompt 组装；不联网、不调用模型、不写文件。
 *   2. 不把知识当答案；断言只检查定义/方法/不确定性存在，不检查具体数字答案。
 *   3. 不改变默认 prompt：未启用知识时 buildSystemMessage 必须与旧行为一致。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { ECONOMIC_KNOWLEDGE, selectEconomicKnowledge, formatEconomicKnowledge, ECONOMIC_KNOWLEDGE_VERSION } from "../src/economic-knowledge.js";
import { buildSystemMessage, SYSTEM_PROMPT_RISK } from "../src/llm/risk-prompt.js";

test("knowledge pack is versioned and non-empty", () => {
  assert.match(ECONOMIC_KNOWLEDGE_VERSION, /^flowcredit\.economic_knowledge\/v/);
  assert.ok(ECONOMIC_KNOWLEDGE.length >= 8);
});

test("RPO question selects the RPO record", () => {
  const records = selectEconomicKnowledge("RPO 132 亿美元相当于年化收入的几倍？它等于覆盖年限吗？");
  assert.ok(records.some(record => record.id === "rpo"));
});

test("net debt question selects liquidity/debt records", () => {
  const records = selectEconomicKnowledge("现金、受限现金、债务和融资租赁如何计算净债务？");
  assert.ok(records.some(record => ["liquidity", "debt-lease"].includes(record.id)));
});

test("knowledge pack contains method and uncertainty, not a canned answer", () => {
  const pack = formatEconomicKnowledge("RPO 覆盖年限与净债务");
  assert.match(pack, /method:/);
  assert.match(pack, /open uncertainty:/);
  assert.match(pack, /not answers/);
});

test("buildSystemMessage appends knowledge only when provided", () => {
  const base = buildSystemMessage("unclear");
  assert.equal(base, SYSTEM_PROMPT_RISK);
  const withKnowledge = buildSystemMessage("unclear", "KNOWLEDGE_PACK");
  assert.ok(withKnowledge.includes("KNOWLEDGE_PACK"));
  assert.ok(withKnowledge.startsWith(SYSTEM_PROMPT_RISK));
});
