/*
 * agent/eval/integrity-reform-01/connector-semantics.mjs — SEC 连接器字段语义缺口
 *
 * 不做什么（硬约束）：
 *   1. 使用真实 createSecEdgarConnector，但 transport 是离线合成 payload；不联网。
 *   2. 不修改连接器；只记录它选择了哪个 concept、哪个值、标签是什么。
 *   3. 合成 fixture 只用于证明候选等价逻辑；不代表任何真实公司。
 */
import { writeFile } from "node:fs/promises";
import { createSecEdgarConnector, SEC_FACTS_URL, SEC_TICKERS_URL } from "../../src/connectors/sec-edgar.js";

const q1 = { start: "2026-01-01", end: "2026-03-31" };
const q2 = { start: "2026-04-01", end: "2026-06-30" };
const q3 = { start: "2026-07-01", end: "2026-09-30" };

function row(value, period, form = "10-Q", filed = "2026-11-01") {
  return { ...period, val: value, form, filed, fy: 2026, fp: "Q3" };
}

const payload = {
  facts: {
    "us-gaap": {
      RevenueFromContractWithCustomerExcludingAssessedTax: { units: { USD: [row(3_661_000_000, q3)] } },
      NetIncomeLoss: { units: { USD: [row(-709_000_000, q3)] } },
      OperatingIncomeLoss: { units: { USD: [row(207_000_000, q3)] } },
      // cash primary absent; only the combined restricted-cash tag exists
      CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents: { units: { USD: [row(6_404_000_000, { end: "2026-09-30" }, "10-Q")] } },
      // debt: tagged carrying amount (47.505B) exists; balance-sheet total would be 46.873B
      DebtInstrumentCarryingAmount: { units: { USD: [row(47_505_000_000, { end: "2026-09-30" }, "10-Q")] } },
      LongTermDebtNoncurrent: { units: { USD: [row(32_417_000_000, { end: "2026-09-30" }, "10-Q")] } },
      LongTermDebtAndCapitalLeaseObligations: { units: { USD: [row(47_522_000_000, { end: "2026-09-30" }, "10-Q")] } },
      // interest: only net nonoperating line exists
      InterestIncomeExpenseNonoperatingNet: { units: { USD: [row(2_022_000_000, q3)] } },
      CostOfGoodsAndServicesSold: { units: { USD: [row(1_183_000_000, q3)] } },
      StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest: { units: { USD: [row(4_025_000_000, { end: "2026-09-30" }, "10-Q")] } }
    },
    dei: {
      EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-09-30", val: 500_000_000, form: "10-Q", filed: "2026-11-01" }] } }
    }
  }
};

// A second payload shows concept drift across periods: Q1 uses the carrying-amount tag,
// Q2 only has noncurrent long-term debt. Same field, different scope across periods.
const driftPayload = structuredClone(payload);
driftPayload.facts["us-gaap"].DebtInstrumentCarryingAmount.units.USD = [row(47_505_000_000, q1)];
driftPayload.facts["us-gaap"].LongTermDebtNoncurrent.units.USD = [row(32_417_000_000, q2)];

async function lookup(source) {
  const transport = async url => ({
    ok: true,
    status: 200,
    text: async () => url === SEC_TICKERS_URL
      ? JSON.stringify([{ cik_str: 999999, ticker: "TEST", title: "Test Fixture" }])
      : JSON.stringify(source)
  });
  const sec = createSecEdgarConnector({ transport, now: () => Date.parse("2026-12-09T00:00:00Z") });
  return sec.lookupPublicCompany({ query: "TEST", periods: 2 });
}

const primary = await lookup(payload);
const drift = await lookup(driftPayload);
const byField = (result, field) => result.facts.find(fact => fact.field === field) || null;

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "REAL_CONNECTOR + SYNTHETIC_FIXTURE",
  primary: {
    cash: byField(primary, "cashUsd"),
    debt: byField(primary, "debtUsd"),
    interest: byField(primary, "interestExpenseUsd"),
    cost: byField(primary, "costOfRevenueUsd"),
    equity: byField(primary, "equityUsd")
  },
  drift: drift.facts.filter(fact => fact.field === "debtUsd").map(fact => ({ periodEnd: fact.periodEnd, concept: fact.concept, value: fact.value })),
  findings: [
    {
      id: "CASH-RESTRICTED-FALLBACK",
      severity: "high",
      conclusion: "cashUsd 在 primary cash 缺失时回退到 CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents，却仍标为 Cash & equivalents；受限现金可被当作可用现金。",
      evidence: `concept=${byField(primary, "cashUsd")?.concept}, value=${byField(primary, "cashUsd")?.value}`
    },
    {
      id: "DEBT-TAG-SCOPE",
      severity: "high",
      conclusion: "debtUsd 优先取 DebtInstrumentCarryingAmount；该 tag 可能是面值/含重叠的债务标签，不等于资产负债表债务总额。",
      evidence: `concept=${byField(primary, "debtUsd")?.concept}, value=${byField(primary, "debtUsd")?.value}`
    },
    {
      id: "DEBT-CURRENT-MISSING",
      severity: "high",
      conclusion: "候选回退到 LongTermDebtNoncurrent 时只含非流动债务，不含短期/流动债务；仍标为 Debt (carrying amount)。",
      evidence: "候选列表包含 LongTermDebtNoncurrent；合成 drift 中 Q2 仅有该概念。"
    },
    {
      id: "DEBT-CONCEPT-DRIFT",
      severity: "high",
      conclusion: "同一字段按每个期末选择第一个有值的候选，允许不同期间使用不同 concept/scope，时间序列可能静默改变口径。",
      evidence: JSON.stringify(drift.facts.filter(fact => fact.field === "debtUsd").map(fact => ({ periodEnd: fact.periodEnd, concept: fact.concept, value: fact.value })))
    },
    {
      id: "INTEREST-NET-FALLBACK",
      severity: "medium",
      conclusion: "interestExpenseUsd 可回退到 InterestIncomeExpenseNonoperatingNet；净利息收入/费用与利息费用不是同一口径。",
      evidence: `concept=${byField(primary, "interestExpenseUsd")?.concept}, value=${byField(primary, "interestExpenseUsd")?.value}`
    },
    {
      id: "COST-DA-SCOPE",
      severity: "medium",
      conclusion: "costOfRevenueUsd 在 CostOfRevenue / CostOfGoodsAndServicesSold / CostOfGoodsSold 之间回退；D&A 是否在成本内可能不同，毛利率口径随之改变。",
      evidence: `concept=${byField(primary, "costOfRevenueUsd")?.concept}`
    }
  ]
};
await writeFile(new URL("./connector-semantics.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({
  primary: output.primary,
  drift: output.drift,
  findings: output.findings.map(item => item.id)
}, null, 2));
