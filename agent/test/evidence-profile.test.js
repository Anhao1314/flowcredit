/*
 * test/evidence-profile.test.js — 结论级证据索引与核验
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只测试纯函数；不联网、不调用模型、不写文件。
 *   2. 不把启发式核验当成语义证明；无法验证的结论必须保留 warning/解释属性。
 *   3. 不测试真实公司数据；使用内联事实形状与合成数字。
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  EVIDENCE_TYPES, buildEvidenceIndex, externalFactSignal, verifyClaims
} from "../src/evidence-profile.js";

const revenueFact = {
  field: "revenueUsd", label: "Revenue", value: 1_000_000_000, unit: "USD",
  periodEnd: "2025-09-30", form: "10-Q", filed: "2025-11-05"
};
const annualFact = {
  field: "revenueUsd", label: "Revenue", value: 9_000_000_000, unit: "USD",
  periodEnd: "2025-12-31", form: "10-K", filed: "2026-02-15"
};
const publicCall = (facts, name = "lookup_public_company") => ({
  name, ok: true,
  result: { ok: true, company: { name: "CoreWeave", ticker: "CRWV" }, facts }
});

test("external-fact predicate separates self-contained math from company retrieval", () => {
  assert.equal(externalFactSignal("我们签了每月 90 万美元固定算力采购，可用容量 1,000 小时，售价 90 美元/小时、变动成本 60 美元/小时，已签需求 600 小时。这笔承诺能覆盖吗？需要多少小时才回本？"), false);
  assert.equal(externalFactSignal("2026 年 6 月这个季度，我们的账单系统汇总收入是 98,000 美元，但 SEC 10-Q 显示 5,000,000 美元。哪个对？评估该用哪个数？"), false);
  assert.equal(externalFactSignal("CFO 说我们历史回款率 96%，但这次提交的账单里，9 月 20 日到期的那张 10,000 美元只收到 5,000。评估到底该用 96% 还是 50%？"), false);
  assert.equal(externalFactSignal("CoreWeave 2025 年的收入是多少？"), true);
  assert.equal(externalFactSignal("CRWV 的净利润是多少？"), true);
  assert.equal(externalFactSignal("NBIS 最新 10-Q 的现金和债务是多少？"), true);
});

test("external-fact predicate ignores domain acronyms such as PUE/ARPU/FCF", () => {
  assert.equal(externalFactSignal("120 张 GPU，PUE 1.25，利用率 55%，报价 A 和 B 哪个更便宜？"), false);
  assert.equal(externalFactSignal("收入增长 18%，客户下降 5%，ARPU 增长 24%，能否同时成立？"), false);
  assert.equal(externalFactSignal("根据 10-Q 摘录：经营现金流 95，capex 260，FCF 应该是多少？"), false);
  assert.equal(externalFactSignal("一家公司的 10-Q 只给了现金 12 亿、OCF -2 亿/季度、capex 3 亿/季度、总债务 18 亿，能否判断 12 个月偿债能力？"), false);
});

test("evidence index distinguishes user numbers, public facts and null fields", () => {
  const index = buildEvidenceIndex({
    prompt: "CoreWeave 2025 年收入是多少？我们有 10 万美元。",
    toolCalls: [
      publicCall([revenueFact, { field: "netIncomeUsd", label: "净利润", value: null, unit: "USD" }])
    ],
    intent: "unclear"
  });
  assert.ok(index.promptNumbers.has("10"));
  assert.ok(index.types.includes(EVIDENCE_TYPES.USER_PROVIDED));
  assert.ok(index.types.includes(EVIDENCE_TYPES.PUBLIC_DOCUMENTED));
  assert.equal(index.factValues.length, 1);
  assert.ok(index.nullFields.has("netIncomeUsd"));
});

test("verifier redacts a number that no prompt or tool payload supports", () => {
  const review = verifyClaims({
    answer: "收入 10 亿美元，净利润 12 亿美元。",
    prompt: "CoreWeave 2025 年的收入是多少？",
    toolCalls: [publicCall([revenueFact])],
    intent: "unclear"
  });
  assert.match(review.answer, /\[未核实\]/);
  assert.ok(review.errors.some(finding => finding.code === "UNSUPPORTED_NUMBER" && finding.token === "12"));
});

test("verifier accepts a unit-scaled fact and rejects the same number without a unit", () => {
  const scaled = verifyClaims({
    answer: "收入 10 亿美元。",
    prompt: "CoreWeave 2025 年的收入是多少？",
    toolCalls: [publicCall([revenueFact])],
    intent: "unclear"
  });
  assert.equal(scaled.errors.some(finding => finding.code === "UNSUPPORTED_NUMBER"), false);
  assert.equal(scaled.answer.includes("[未核实]"), false);

  const unscaled = verifyClaims({
    answer: "收入 10 美元。",
    prompt: "CoreWeave 2025 年的收入是多少？",
    toolCalls: [publicCall([revenueFact])],
    intent: "unclear"
  });
  assert.ok(unscaled.errors.some(finding => finding.code === "UNSUPPORTED_NUMBER" && finding.token === "10"));
});

test("verifier catches an annual fact presented as a quarter", () => {
  const review = verifyClaims({
    answer: "本季度收入 90 亿美元。",
    prompt: "CoreWeave 的收入是多少？",
    toolCalls: [publicCall([annualFact])],
    intent: "unclear"
  });
  assert.ok(review.errors.some(finding => finding.code === "PERIOD_MISMATCH"));
});

test("verifier catches null presented as zero", () => {
  const review = verifyClaims({
    answer: "净利润为 0。",
    prompt: "CoreWeave 的净利润是多少？",
    toolCalls: [publicCall([{ field: "netIncomeUsd", label: "净利润", value: null, unit: "USD" }])],
    intent: "unclear"
  });
  assert.ok(review.errors.some(finding => finding.code === "NULL_AS_ZERO"));
});

test("verifier accepts a reproducible equation and rejects a wrong one", () => {
  const correct = verifyClaims({
    answer: "100 × 1.30 = 130。",
    prompt: "单价 1.30，数量 100。",
    toolCalls: []
  });
  assert.equal(correct.errors.some(finding => finding.code === "CALCULATION_MISMATCH"), false);
  assert.ok(correct.evidenceProfile.types.includes(EVIDENCE_TYPES.COMPUTED));

  const wrong = verifyClaims({
    answer: "100 × 1.30 = 140。",
    prompt: "单价 1.30，数量 100。",
    toolCalls: []
  });
  assert.ok(wrong.errors.some(finding => finding.code === "CALCULATION_MISMATCH"));
});

test("verifier grounds calculate results, including percent conversion", () => {
  const review = verifyClaims({
    answer: "超大规模客户占比为 54.7%；含全部租赁的净债务为 620.97 亿美元。",
    prompt: "数据中心收入 890.23 亿美元，超大规模客户 487.10 亿美元；现金 41.22 亿美元、债务 468.73 亿美元、融资租赁 6.49 亿美元、经营租赁 186.97 亿美元。",
    toolCalls: [
      { name: "calculate", ok: true, result: { ok: true, expression: "487.10 / 890.23", value: 0.5471619693786999 } },
      { name: "calculate", ok: true, result: { ok: true, expression: "468.73 + 6.49 + 186.97 - 41.22", value: 620.97 } }
    ]
  });
  assert.equal(review.errors.some(finding => finding.code === "UNSUPPORTED_NUMBER"), false);
  assert.ok(review.evidenceProfile.types.includes(EVIDENCE_TYPES.COMPUTED));
});

test("verifier still redacts a computed number absent from calculate results", () => {
  const review = verifyClaims({
    answer: "含全部租赁的净债务为 620.97 亿美元。",
    prompt: "现金 41.22 亿美元、债务 468.73 亿美元、融资租赁 6.49 亿美元、经营租赁 186.97 亿美元。",
    toolCalls: [
      { name: "calculate", ok: true, result: { ok: true, expression: "(468.73 + 6.49 + 186.97) - (41.22 + 22.82)", value: 598.15 } }
    ]
  });
  assert.ok(review.errors.some(finding => finding.code === "UNSUPPORTED_NUMBER" && finding.token === "620.97"));
});

test("verifier warns rather than redacts a derived operand in a self-contained calculation", () => {
  const review = verifyClaims({
    answer: "80 × 1.30 = 104。",
    prompt: "数量从 100 涨到 180，单价 1.30。",
    toolCalls: []
  });
  assert.equal(review.errors.length, 0);
  assert.ok(review.findings.some(finding => finding.code === "DERIVED_UNVERIFIED" && finding.severity === "warning"));
  assert.equal(review.answer.includes("[未核实]"), false);
});

test("verifier flags a dollar result derived from million-scale operands", () => {
  const review = verifyClaims({
    answer: "输出增量 80 百万，单价下降 0.10 美元/百万，收入变化 80 × 0.10 = 8.00 美元。",
    prompt: "输出用量从 100 涨到 180（百万），单价从 1.30 降到 1.20 美元/百万。",
    toolCalls: []
  });
  assert.ok(review.errors.some(finding => finding.code === "UNIT_SCALE_MISMATCH"));
});

test("verifier accepts ratio 1 as 100% and does not flag the chained equation", () => {
  const review = verifyClaims({
    answer: "用量占比 (80 + 100) / (80 + 100) = 100%，且 250/250=1=100%。",
    prompt: "输出用量从 100 涨到 180（百万），单价从 1.30 降到 1.20 美元/百万；input 用量 400→500。",
    toolCalls: []
  });
  assert.equal(review.errors.some(finding => finding.code === "CALCULATION_MISMATCH"), false);
});

test("verifier flags million-scale operands reported as dollars, even in a chained equation", () => {
  const review = verifyClaims({
    answer: "output 增量 80 百万，单价降 0.10 美元 → 收入变化 = 80 × (1.30 - 1.20) = +80 × 0.10 = +8.00 美元。",
    prompt: "输出用量从 100 涨到 180（百万），单价从 1.30 降到 1.20 美元/百万；input 用量 400→500。",
    toolCalls: []
  });
  assert.ok(review.errors.some(finding => finding.code === "UNIT_SCALE_MISMATCH"));
});

test("verifier accepts 9,500万 as 95 million when the prompt says 95 million", () => {
  const review = verifyClaims({
    answer: "经营现金流 95 百万美元 = 9,500 万美元。",
    prompt: "经营现金流 95 百万美元，资本开支 260 百万美元。",
    toolCalls: []
  });
  assert.equal(review.errors.some(finding => finding.code === "UNSUPPORTED_NUMBER"), false);
});

test("verifier grounds a unit-scaled commitment payload", () => {
  const review = verifyClaims({
    answer: "未来 12 个月承诺支出 12 亿美元。",
    prompt: "它的算力承诺覆盖度是多少？",
    toolCalls: [{
      name: "fetch_public_commitments", ok: true,
      result: { ok: true, filing: { accession: "000" }, commitments: { twelveMonthCommittedSpendUsd: 1_200_000_000 } }
    }]
  });
  assert.equal(review.errors.some(finding => finding.code === "UNSUPPORTED_NUMBER"), false);
});

test("verifier warns on segment attribution without segment evidence", () => {
  const review = verifyClaims({
    answer: "其中 GPU 云业务占比 60%。",
    prompt: "CoreWeave 的收入是多少？",
    toolCalls: [publicCall([revenueFact])],
    intent: "unclear"
  });
  assert.ok(review.findings.some(finding => finding.code === "SEGMENT_SCOPE_UNVERIFIED" && finding.severity === "warning"));
});

test("IR01 P0-03: financial amounts do not escape verification due to digit count or year shape", () => {
  for (const amount of ["1234567890123", "100000000000", "100,000,000,000", "2024", "2,024"]) {
    const review = verifyClaims({ prompt: "说明现金流。", answer: "收入为 " + amount + " 美元。" });
    assert.ok(review.errors.some(f => f.code === "UNSUPPORTED_NUMBER"), amount);
    assert.match(review.answer, /\[未核实\]/, amount);
  }
});

test("IR01 P0-03: actual filing reference and period survive amount redaction", () => {
  const accession = "0001234567-24-000123";
  const review = verifyClaims({
    prompt: "说明现金流。",
    answer: "2024 年 Q1，10-Q，2024-03-31，accession " + accession + "。收入 2024 美元。"
  });
  assert.ok(review.errors.some(f => f.code === "UNSUPPORTED_NUMBER" && f.token === "2024"));
  assert.ok(review.answer.includes(accession));
  assert.ok(review.answer.includes("2024 年 Q1，10-Q，2024-03-31"));
  assert.match(review.answer, /收入 \[未核实\] 美元/);
});

test("IR01 P0-03: large supplied amounts remain usable with or without separators", () => {
  const review = verifyClaims({ prompt: "收入 1234567890123 美元。", answer: "收入为 1,234,567,890,123 美元。" });
  assert.equal(review.errors.length, 0);
});

test("IR01 P0-05: an equation cannot downgrade unrelated unsupported prose", () => {
  const review = verifyClaims({ prompt: "收入 100 美元，成本 50 美元。", answer: "100-50=50。净利润为 98765 美元。" });
  assert.ok(review.errors.some(f => f.code === "UNSUPPORTED_NUMBER" && f.token === "98765"));
  assert.match(review.answer, /净利润为 \[未核实\]/);
});

test("IR01 P0-05: a local operand warning cannot authorize reuse of that operand as a separate fact", () => {
  const review = verifyClaims({ prompt: "数量从 100 涨到 180，单价 1.30。", answer: "80 × 1.30 = 104。净利润 80 美元。" });
  assert.ok(review.errors.some(f => f.code === "UNSUPPORTED_NUMBER" && f.token === "80"));
  assert.match(review.answer, /净利润 \[未核实\]/);
});
