/*
 * agent/eval/discovery01/coreweave-research.mjs — Discovery 01 first real economic case
 *
 * 不做什么（硬约束）：
 *   1. 只读取 SEC 公开 XBRL facts；不抓取受限数据、不调用付费 API。
 *   2. 不编造 Token、GPU 利用率、推理价格、客户集中度或单位成本。
 *   3. 不把财务比率直接写成经济结论；事实、计算、解释、未知分开记录。
 *   4. 原始 facts 与公式落盘，供独立复算。
 */
import { writeFile } from "node:fs/promises";
import { evaluateExpression } from "../../src/calculation.js";

const CIK = "0001769628";
const FACTS_URL = `https://data.sec.gov/api/xbrl/companyfacts/CIK${CIK}.json`;
const UA = "FlowCredit research contact@flowcredit.local";
const retrievedAt = new Date().toISOString();

const payload = await (await fetch(FACTS_URL, { headers: { "User-Agent": UA, Accept: "application/json" } })).json();
const gaap = payload.facts?.["us-gaap"] || {};

function fact(concept, { start = null, end, form, filedPrefix = null } = {}) {
  const rows = gaap[concept]?.units?.USD || [];
  const row = rows.find(item =>
    item.end === end && item.form === form &&
    (start == null || item.start === start) &&
    (filedPrefix == null || String(item.filed).startsWith(filedPrefix))
  );
  if (!row) throw new Error(`missing fact ${concept} ${start || ""}..${end} ${form} ${filedPrefix || ""}`);
  return { concept, ...row, sourceUrl: FACTS_URL };
}

const q3_26 = {
  revenue: fact("RevenueFromContractWithCustomerExcludingAssessedTax", { start: "2026-07-01", end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  cost: fact("CostOfGoodsAndServicesSold", { start: "2026-07-01", end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  operatingIncome: fact("OperatingIncomeLoss", { start: "2026-07-01", end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  netIncome: fact("NetIncomeLoss", { start: "2026-07-01", end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  interest: fact("InterestExpenseDebt", { start: "2026-07-01", end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" })
};
const q3_25 = {
  revenue: fact("RevenueFromContractWithCustomerExcludingAssessedTax", { start: "2025-07-01", end: "2025-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  cost: fact("CostOfGoodsAndServicesSold", { start: "2025-07-01", end: "2025-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  operatingIncome: fact("OperatingIncomeLoss", { start: "2025-07-01", end: "2025-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  netIncome: fact("NetIncomeLoss", { start: "2025-07-01", end: "2025-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  interest: fact("InterestExpenseDebt", { start: "2025-07-01", end: "2025-09-30", form: "10-Q", filedPrefix: "2026-11" })
};
const ytd_26 = {
  revenue: fact("RevenueFromContractWithCustomerExcludingAssessedTax", { start: "2026-01-01", end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  cost: fact("CostOfGoodsAndServicesSold", { start: "2026-01-01", end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  ocf: fact("NetCashProvidedByUsedInOperatingActivities", { start: "2026-01-01", end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  capex: fact("PaymentsToAcquirePropertyPlantAndEquipment", { start: "2026-01-01", end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" })
};
const ytd_25 = {
  revenue: fact("RevenueFromContractWithCustomerExcludingAssessedTax", { start: "2025-01-01", end: "2025-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  cost: fact("CostOfGoodsAndServicesSold", { start: "2025-01-01", end: "2025-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  ocf: fact("NetCashProvidedByUsedInOperatingActivities", { start: "2025-01-01", end: "2025-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  capex: fact("PaymentsToAcquirePropertyPlantAndEquipment", { start: "2025-01-01", end: "2025-09-30", form: "10-Q", filedPrefix: "2026-11" })
};
const balance = {
  debt: fact("DebtInstrumentCarryingAmount", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  operatingLease: fact("OperatingLeaseLiability", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  financeLease: fact("FinanceLeaseLiability", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  cash: fact("CashAndCashEquivalentsAtCarryingValue", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  restrictedCurrent: fact("RestrictedCashAndCashEquivalentsAtCarryingValue", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  restrictedNoncurrent: fact("RestrictedCashAndCashEquivalentsNoncurrent", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  equity: fact("StockholdersEquity", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  backlog: fact("RevenueRemainingPerformanceObligation", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  grossPpe: fact("PropertyPlantAndEquipmentGross", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  accumulatedDepreciation: fact("AccumulatedDepreciationDepletionAndAmortizationPropertyPlantAndEquipment", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  netPpe: fact("PropertyPlantAndEquipmentNet", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" }),
  deferredRevenue: fact("ContractWithCustomerLiability", { end: "2026-09-30", form: "10-Q", filedPrefix: "2026-11" })
};
// The XBRL tag `LongTermDebtMaturitiesRepaymentsOfPrincipalInNextTwelveMonths` at
// 2026-09-30 is 10,974 — but the filing table shows 10,974 as the *2027* column and
// 2,433 as the remainder of 2026. The filer mis-mapped the tag. We therefore derive
// the next-12-months principal from the disclosed annual buckets instead:
// remainder 2026 (2,433) + 9/12 of 2027 (10,974) = 10,663.5, assuming even quarterly
// distribution. This is an estimate, not a filed fact.
const debtPrincipal = {
  remainder2026Usd: 2_433_000_000,
  year2027Usd: 10_974_000_000,
  next12mEstimateUsd: 2_433_000_000 + 10_974_000_000 * 9 / 12,
  source: "10-Q Note 10 future principal payments table",
  xbrlTagMismatch: "us-gaap:LongTermDebtMaturitiesRepaymentsOfPrincipalInNextTwelveMonths is tagged with the 2027 value (10,974), not the next-12-month value; do not use it as a maturity figure without checking the table."
};
// Cash-flow D&A is not tagged as a single us-gaap fact in this filing; the 10-Q
// statement shows 4,429 (9M 2026) and 1,633 (9M 2025) in USD millions. These are
// transcribed from the filing, not computed.
const cashFlowDa = {
  nineMonths2026Usd: 4_429_000_000,
  nineMonths2025Usd: 1_633_000_000,
  source: "condensed consolidated statements of cash flows (10-Q, 2026-11-12)",
  url: "https://www.sec.gov/Archives/edgar/data/1769628/000176962826000465/R6.htm"
};
const netInterestExpense = {
  q3_2026Usd: 846_000_000,
  q3_2025Usd: 310_000_000,
  nineMonths2026Usd: 2_022_000_000,
  nineMonths2025Usd: 841_000_000,
  source: "condensed consolidated statements of operations (10-Q, 2026-11-12)",
  note: "Net interest expense line; differs from interest expense on debt (769M Q3 2026) because of interest income and other items."
};

const calculations = [];
function calc(id, formula, inputs, unit, note) {
  const substituted = formula.replace(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g, key => {
    if (!Object.hasOwn(inputs, key)) throw new Error(`missing input ${key} for ${id}`);
    return String(inputs[key]);
  });
  const result = evaluateExpression(substituted);
  calculations.push({ id, formula, inputs, value: result.value, unit, note });
  return result.value;
}

calc("q3_revenue_growth_pct", "((r26 / r25) - 1) * 100", { r26: q3_26.revenue.val, r25: q3_25.revenue.val }, "%", "Q3 2026 vs Q3 2025");
calc("q3_gross_margin_pct", "((r26 - c26) / r26) * 100", { r26: q3_26.revenue.val, c26: q3_26.cost.val }, "%", "SEC gross profit proxy = revenue - cost of goods/services");
calc("q3_gross_margin_prior_pct", "((r25 - c25) / r25) * 100", { r25: q3_25.revenue.val, c25: q3_25.cost.val }, "%", "Q3 2025");
calc("q3_operating_margin_pct", "(oi26 / r26) * 100", { oi26: q3_26.operatingIncome.val, r26: q3_26.revenue.val }, "%", "Q3 2026");
calc("q3_operating_margin_prior_pct", "(oi25 / r25) * 100", { oi25: q3_25.operatingIncome.val, r25: q3_25.revenue.val }, "%", "Q3 2025");
calc("q3_net_margin_pct", "(ni26 / r26) * 100", { ni26: q3_26.netIncome.val, r26: q3_26.revenue.val }, "%", "Q3 2026");
calc("q3_net_margin_prior_pct", "(ni25 / r25) * 100", { ni25: q3_25.netIncome.val, r25: q3_25.revenue.val }, "%", "Q3 2025");
calc("q3_interest_coverage_x", "oi26 / int26", { oi26: q3_26.operatingIncome.val, int26: q3_26.interest.val }, "x", "Operating income / interest expense; <1 means operations do not cover interest");
calc("q3_interest_coverage_prior_x", "oi25 / int25", { oi25: q3_25.operatingIncome.val, int25: q3_25.interest.val }, "x", "Q3 2025");
calc("ytd_interest_coverage_x", "oi26 / int26", { oi26: 14_000_000, int26: 1_754_000_000 }, "x", "9M 2026 operating income / interest expense on debt");
calc("ytd_interest_coverage_prior_x", "oi25 / int25", { oi25: 44_000_000, int25: 797_000_000 }, "x", "9M 2025");
calc("ytd_revenue_growth_pct", "((r26 / r25) - 1) * 100", { r26: ytd_26.revenue.val, r25: ytd_25.revenue.val }, "%", "9M 2026 vs 9M 2025");
calc("ytd_capex_intensity_prior_pct", "(capex25 / r25) * 100", { capex25: ytd_25.capex.val, r25: ytd_25.revenue.val }, "%", "9M 2025 capex / revenue");
calc("ytd_gross_margin_pct", "((r26 - c26) / r26) * 100", { r26: ytd_26.revenue.val, c26: ytd_26.cost.val }, "%", "9M 2026");
calc("ytd_gross_margin_prior_pct", "((r25 - c25) / r25) * 100", { r25: ytd_25.revenue.val, c25: ytd_25.cost.val }, "%", "9M 2025");
calc("ytd_net_margin_pct", "((ni26) / r26) * 100", { ni26: -2_075_000_000, r26: ytd_26.revenue.val }, "%", "9M 2026; net loss from the same 10-Q");
calc("ytd_net_margin_prior_pct", "((ni25) / r25) * 100", { ni25: -715_000_000, r25: ytd_25.revenue.val }, "%", "9M 2025");
calc("ytd_fcf_margin_prior_pct", "((ocf25 - capex25) / r25) * 100", { ocf25: ytd_25.ocf.val, capex25: ytd_25.capex.val, r25: ytd_25.revenue.val }, "%", "9M 2025");
calc("ytd_ocf_m", "ocf26 / 1000000", { ocf26: ytd_26.ocf.val }, "USD million", "9M 2026");
calc("ytd_capex_m", "capex26 / 1000000", { capex26: ytd_26.capex.val }, "USD million", "9M 2026");
calc("ytd_fcf_m", "(ocf26 - capex26) / 1000000", { ocf26: ytd_26.ocf.val, capex26: ytd_26.capex.val }, "USD million", "OCF - capex; not a substitute for full FCF");
calc("ytd_fcf_prior_m", "(ocf25 - capex25) / 1000000", { ocf25: ytd_25.ocf.val, capex25: ytd_25.capex.val }, "USD million", "9M 2025");
calc("ytd_capex_intensity_pct", "(capex26 / r26) * 100", { capex26: ytd_26.capex.val, r26: ytd_26.revenue.val }, "%", "9M 2026 capex / revenue");
calc("ytd_fcf_margin_pct", "((ocf26 - capex26) / r26) * 100", { ocf26: ytd_26.ocf.val, capex26: ytd_26.capex.val, r26: ytd_26.revenue.val }, "%", "9M 2026");
calc("total_debt_and_leases_bn", "(debt + oplease + fleases) / 1000000000", { debt: balance.debt.val, oplease: balance.operatingLease.val, fleases: balance.financeLease.val }, "USD billion", "Debt carrying amount + operating lease liability + finance lease liability");
calc("cash_including_restricted_bn", "(cash + rc + rnc) / 1000000000", { cash: balance.cash.val, rc: balance.restrictedCurrent.val, rnc: balance.restrictedNoncurrent.val }, "USD billion", "Cash + current/noncurrent restricted cash");
calc("net_debt_bn", "(debt + oplease + fleases - cash - rc - rnc) / 1000000000", { debt: balance.debt.val, oplease: balance.operatingLease.val, fleases: balance.financeLease.val, cash: balance.cash.val, rc: balance.restrictedCurrent.val, rnc: balance.restrictedNoncurrent.val }, "USD billion", "Debt+leases minus cash/restricted; not a solvency conclusion");
calc("debt_to_equity_x", "(debt + oplease + fleases) / equity", { debt: balance.debt.val, oplease: balance.operatingLease.val, fleases: balance.financeLease.val, equity: balance.equity.val }, "x", "Balance-sheet leverage; leases included");
calc("backlog_to_ytd_revenue_x", "backlog / r26", { backlog: balance.backlog.val, r26: ytd_26.revenue.val }, "x", "Remaining performance obligation / 9M revenue; not cash");
calc("rpo_near_24m_bn", "backlog * 36 / 100 / 1000000000", { backlog: balance.backlog.val }, "USD billion", "36% of RPO expected over the initial 24 months (company disclosure)");
calc("rpo_24m_to_annualized_q3_revenue_x", "(backlog * 36 / 100) / (q3r * 4)", { backlog: balance.backlog.val, q3r: q3_26.revenue.val }, "x", "Near-term RPO / annualized Q3 revenue; not cash");
calc("q3_da_to_revenue_pct", "(da26 / r26) * 100", { da26: cashFlowDa.nineMonths2026Usd / 3, r26: q3_26.revenue.val }, "%", "Cash-flow D&A / 3 used as a Q3 proxy; disclosed only for 9M");
calc("ytd_da_to_revenue_pct", "(da26 / r26) * 100", { da26: cashFlowDa.nineMonths2026Usd, r26: ytd_26.revenue.val }, "%", "9M 2026 cash-flow D&A / revenue");
calc("ytd_da_to_revenue_prior_pct", "(da25 / r25) * 100", { da25: cashFlowDa.nineMonths2025Usd, r25: ytd_25.revenue.val }, "%", "9M 2025");
calc("ytd_ebitda_proxy_m", "(oi26 + da26) / 1000000", { oi26: 14_000_000, da26: cashFlowDa.nineMonths2026Usd }, "USD million", "Operating income + D&A; a proxy, not a covenant EBITDA");
calc("ytd_interest_to_ocf_pct", "(netInt26 / ocf26) * 100", { netInt26: netInterestExpense.nineMonths2026Usd, ocf26: ytd_26.ocf.val }, "%", "Net interest expense / operating cash flow");
calc("ytd_capex_to_ocf_x", "capex26 / ocf26", { capex26: ytd_26.capex.val, ocf26: ytd_26.ocf.val }, "x", "Capex / OCF; >1 means capex exceeds operating cash generation");
calc("ytd_ocf_growth_pct", "((ocf26 / ocf25) - 1) * 100", { ocf26: ytd_26.ocf.val, ocf25: ytd_25.ocf.val }, "%", "9M 2026 vs 9M 2025");
calc("ytd_capex_growth_pct", "((capex26 / capex25) - 1) * 100", { capex26: ytd_26.capex.val, capex25: ytd_25.capex.val }, "%", "9M 2026 vs 9M 2025");
calc("ytd_revenue_growth_minus_ocf_growth_pp", "(((r26 / r25) - 1) - ((ocf26 / ocf25) - 1)) * 100", { r26: ytd_26.revenue.val, r25: ytd_25.revenue.val, ocf26: ytd_26.ocf.val, ocf25: ytd_25.ocf.val }, "pp", "Revenue growth minus OCF growth; positive = revenue outgrows cash generation");
calc("deferred_revenue_to_ytd_revenue_pct", "(deferred / r26) * 100", { deferred: balance.deferredRevenue.val, r26: ytd_26.revenue.val }, "%", "Deferred revenue balance / 9M revenue");
calc("debt_due_12m_to_cash_x", "debt12 / (cash + rc + rnc)", { debt12: debtPrincipal.next12mEstimateUsd, cash: balance.cash.val, rc: balance.restrictedCurrent.val, rnc: balance.restrictedNoncurrent.val }, "x", "Estimated next-12-month principal (2026 remainder + 9/12 of 2027) / cash incl. restricted; estimate, not a filed fact");
calc("debt_due_12m_to_ocf_x", "debt12 / ocf26", { debt12: debtPrincipal.next12mEstimateUsd, ocf26: ytd_26.ocf.val }, "x", "Estimated next-12-month principal / 9M OCF; estimate, not a filed fact");
calc("debt_plus_leases_to_equity_prior_x", "(debt + oplease) / equity", { debt: 14_205_268_000, oplease: 4_724_341_000, equity: 3_878_000_000 }, "x", "2025-09-30, excluding finance leases (not fetched for that date)");
calc("debt_growth_pct", "(debt26 / debt25 - 1) * 100", { debt26: balance.debt.val, debt25: 14_205_268_000 }, "%", "2026-09-30 vs 2025-09-30 carrying amount");
calc("operating_lease_growth_pct", "(oplease26 / oplease25 - 1) * 100", { oplease26: balance.operatingLease.val, oplease25: 4_724_341_000 }, "%", "2026-09-30 vs 2025-09-30");

const facts = Object.fromEntries(Object.entries({ q3_26, q3_25, ytd_26, ytd_25, balance }).map(([group, values]) => [
  group,
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, {
    concept: value.concept, start: value.start ?? null, end: value.end, val: value.val,
    form: value.form, filed: value.filed, accn: value.accn, fy: value.fy ?? null, fp: value.fp ?? null
  }]))
]));

const output = {
  generatedAt: retrievedAt,
  evidence: "PUBLIC_DOCUMENTED",
  entity: { name: payload.entityName, cik: CIK, sourceUrl: FACTS_URL, userAgent: UA },
  facts,
  debtPrincipal,
  priorBalance: {
    asOf: "2025-09-30",
    debtUsd: 14_205_268_000,
    operatingLeaseUsd: 4_724_341_000,
    equityUsd: 3_878_000_000,
    cashUsd: 1_894_000_000,
    note: "Same XBRL concepts at the prior-year balance-sheet date; used to show the direction of leverage, not to restate the prior quarter."
  },
  calculations,
  qualitative: {
    filing: {
      accession: "0001769628-26-000465", form: "10-Q", filed: "2026-11-12",
      url: "https://www.sec.gov/Archives/edgar/data/1769628/000176962826000465/crwv-20260930.htm"
    },
    customerConcentration: {
      q3_2026_topTwoPct: [30, 24],
      q3_2025_topOnePct: 67,
      note: "10-Q states top two customers were ~30% and ~24% of Q3 2026 revenue; prior-year top customer was ~67%; no other customer >=10%."
    },
    committedContracts: "Committed take-or-pay contracts were 98% of revenue in both Q3 2026 and Q3 2025.",
    growthSource: "MD&A: ~90% of the Q3 2026 revenue increase and ~92% of the 9M increase came from expansion within the existing customer base; the remainder from new customers.",
    rpoSchedule: "RPO $132.3B at 2026-09-30; 36% expected over initial 24 months, 38% months 25-48, remainder months 49-86.",
    namedCommitments: [
      "OpenAI committed up to ~$6.5B through 2031-05-31.",
      "Meta committed up to ~$21.0B through 2032-12-20 (including an option through 2032-04-10)."
    ]
  },
  interpretationBoundaries: [
    "XBRL facts are filed figures; they do not reveal token volume, GPU utilization, inference price, unit cost or contract-level margins.",
    "FCF here is OCF minus capex; it is not a full free-cash-flow-to-firm measure and ignores lease principal, capitalized interest and working-capital timing.",
    "Debt includes operating and finance lease liabilities; it is a balance-sheet measure, not a maturity schedule.",
    "Backlog is remaining performance obligation, not cash and not a guarantee of margin.",
    "Revenue growth and accounting margins do not by themselves establish economic value creation; ROIC versus cost of capital and asset life are not available from these facts."
  ],
  missingAIEconomics: [
    "Token usage / inference volume by model and customer",
    "GPU utilization and effective capacity",
    "Inference price and unit cost per token",
    "Contract duration, take-or-pay terms and customer credit quality",
    "Depreciation policy / useful life by asset class",
    "Cost of capital and return on invested capital"
  ],
  assetLifeDisclosure: {
    source: "FY2025 10-K (accession 0001769628-26-000104), property and equipment policy note",
    technologyEquipmentLifeYears: 6,
    change: "Effective 2023-01-01, computing equipment useful life changed from 5 to 6 years; 2023 total expense reduction $20M.",
    note: "Management estimate; not a machine-readable XBRL fact for this filer. Longer life lowers annual D&A and flatters near-term margin versus a 4-5 year view."
  }
};
await writeFile(new URL("./coreweave-research.json", import.meta.url), JSON.stringify(output, null, 2));
await writeFile(new URL("./coreweave-facts.json", import.meta.url), JSON.stringify({ generatedAt: retrievedAt, entity: output.entity, facts }, null, 2));
console.log(JSON.stringify({ entity: output.entity.name, calculations: calculations.length, facts: Object.values(facts).reduce((n, g) => n + Object.keys(g).length, 0) }));
for (const item of calculations) console.log(item.id, item.value, item.unit);
