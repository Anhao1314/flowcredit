/*
 * pit-and-conflict.test.js — REFORM 02 honesty fixes.
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 不把“后发重述”当成早期可得数据：所有历史观测必须按 filed 截断。
 *   2. 不把不同期间/不同口径自动判成数值冲突：只有同期间且差异 >5% 才标 numeric-conflict。
 *   3. 冲突时保留双方原值、期间与相对差异；采用申报值必须写明，不得静默覆盖。
 *   4. 不修改评估引擎权重、不改权威字段。
 */
import assert from "node:assert/strict";
import test from "node:test";

import { observationsForCompany } from "../src/research/panel.js";
import { buildEvidenceConflicts } from "../src/workflows/company-discovery.js";

function fact(field, value, periodEnd, filed, extra = {}) {
  return { field, label: field, concept: field, value, unit: "USD", periodEnd, filed, form: "10-Q", ...extra };
}

test("a later restatement never leaks into the earlier filed snapshot", () => {
  const lookup = {
    company: { name: "Restated Compute", ticker: "RST", cik: 9 },
    facts: [
      fact("revenueUsd", 100, "2022-03-31", "2022-05-10"),
      fact("debtUsd", 50, "2022-03-31", "2022-05-10"),
      // A 2024 amendment restates the same period with different values.
      fact("revenueUsd", 400, "2022-03-31", "2024-03-01"),
      fact("debtUsd", 200, "2022-03-31", "2024-03-01")
    ]
  };
  const observations = observationsForCompany(lookup);
  const first = observations.find(item => item.periodEnd === "2022-03-31");
  assert.ok(first, "the first filed snapshot must exist");
  assert.equal(first.revenueUsd, 100, "the 2022 snapshot must not use the 2024 restatement");
  assert.equal(first.debtUsd, 50, "all fields, not only revenue, are cut off at the filed date");
  assert.equal(first.filed, "2022-05-10");
});

test("facts without a valid filed date are unknown and never used early", () => {
  const lookup = {
    company: { name: "Undated", ticker: "UND", cik: 10 },
    facts: [
      fact("revenueUsd", 100, "2022-03-31", "2022-05-10"),
      fact("debtUsd", 999, "2022-03-31", null)
    ]
  };
  const observation = observationsForCompany(lookup).find(item => item.periodEnd === "2022-03-31");
  assert.equal(observation.debtUsd, null, "an undated fact cannot be treated as available");
});

test("numeric conflicts need the same period and a material gap", () => {
  const sameperiod = buildEvidenceConflicts({
    declaredDraft: { revenueUsd: 100_000, periodEnd: "2026-09-30" },
    publicDraft: { revenueUsd: 1_220_000_000 },
    basis: "10-Q 2026-09-30"
  });
  assert.equal(sameperiod.length, 1);
  assert.equal(sameperiod[0].kind, "numeric-conflict");
  assert.equal(sameperiod[0].declared, 100_000);
  assert.equal(sameperiod[0].public, 1_220_000_000);
  assert.equal(sameperiod[0].declaredPeriod, "2026-09-30");
  assert.equal(sameperiod[0].publicPeriod, "2026-09-30");
  assert.ok(sameperiod[0].relativeDiffPct > 5);

  const differentPeriod = buildEvidenceConflicts({
    declaredDraft: { revenueUsd: 100_000, periodEnd: "2026-06-30" },
    publicDraft: { revenueUsd: 1_220_000_000 },
    basis: "10-Q 2026-09-30"
  });
  assert.equal(differentPeriod[0].kind, "period-mismatch");
  assert.notEqual(differentPeriod[0].kind, "numeric-conflict");

  const close = buildEvidenceConflicts({
    declaredDraft: { revenueUsd: 100_000, periodEnd: "2026-09-30" },
    publicDraft: { revenueUsd: 103_000 },
    basis: "10-Q 2026-09-30"
  });
  assert.equal(close.length, 0, "a <=5% gap is not a conflict");

  const unknownPeriod = buildEvidenceConflicts({
    declaredDraft: { revenueUsd: 100_000 },
    publicDraft: { revenueUsd: 1_220_000_000 },
    basis: "10-Q 2026-09-30"
  });
  assert.equal(unknownPeriod[0].kind, "period-unknown", "a missing declared period is not a numeric conflict");
});

test("a missing declared or public value is not a conflict", () => {
  assert.equal(buildEvidenceConflicts({ declaredDraft: {}, publicDraft: { revenueUsd: 1 }, basis: "10-K 2026-12-31" }).length, 0);
  assert.equal(buildEvidenceConflicts({ declaredDraft: { revenueUsd: 1 }, publicDraft: {}, basis: null }).length, 0);
});