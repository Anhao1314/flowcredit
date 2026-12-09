/*
 * agent/eval/discovery02/companies.mjs — 三家商业模式企业的同口径数据集
 *
 * 不做什么（硬约束）：
 *   1. 只取 SEC companyfacts 与 10-Q/10-K 已披露数字；缺失即 null，不插值、不补全。
 *   2. 不把 group financials 当成 AI 业务数据；能分离的 segment 单独记录，不能分离的标 UNKNOWN。
 *   3. 不比较不同期间而不标注；NVIDIA 最新 10-Q 比 CRWV/MSFT 早一个季度，必须显式披露。
 *   4. 不输出估值、目标价、信用结论；只记录会计结构与可复算比率。
 */
import { writeFile } from "node:fs/promises";
import { evaluateExpression } from "../../src/calculation.js";

const UA = "FlowCredit research contact@flowcredit.local";
const retrievedAt = new Date().toISOString();
const companies = {
  CRWV: {
    cik: "0001769628",
    name: "CoreWeave",
    model: "GPU neocloud / asset-heavy infrastructure",
    revenueTag: "RevenueFromContractWithCustomerExcludingAssessedTax",
    costTag: "CostOfGoodsAndServicesSold",
    daTag: "DepreciationDepletionAndAmortization",
    daOverride: { fy: 2454, ytd: 4429, ytdPrior: 1633, note: "cash-flow D&A (9M 2026 / 9M 2025 / FY2025)" },
    liquidityTags: ["MarketableSecuritiesCurrent"],
    latest: { start: "2026-07-01", end: "2026-09-30", filed: "2026-11" },
    prior: { start: "2025-07-01", end: "2025-09-30", filed: "2026-11" },
    ytd: { start: "2026-01-01", end: "2026-09-30", filed: "2026-11" },
    ytdPrior: { start: "2025-01-01", end: "2025-09-30", filed: "2026-11" },
    fy: { start: "2025-01-01", end: "2025-12-31", filed: "2026-03" },
    balanceEnd: "2026-09-30",
    balanceFiled: "2026-11"
  },
  NVDA: {
    cik: "0001045810",
    name: "NVIDIA",
    model: "Fabless compute designer / supplier",
    revenueTag: "Revenues",
    costTag: "CostOfRevenue",
    daTag: "DepreciationDepletionAndAmortization",
    daOverride: { fy: 2843, ytd: 2124, ytdPrior: 1280, note: "cash-flow D&A (6M FY2027 / 6M FY2026 / FY2026)" },
    liquidityTags: ["DebtSecuritiesCurrent"],
    latest: { start: "2026-04-27", end: "2026-07-26", filed: "2026-08" },
    prior: { start: "2025-04-28", end: "2025-07-27", filed: "2026-08" },
    ytd: { start: "2026-01-26", end: "2026-07-26", filed: "2026-08" },
    ytdPrior: { start: "2025-01-27", end: "2025-07-27", filed: "2026-08" },
    fy: { start: "2025-01-27", end: "2026-01-25", filed: "2026-02" },
    balanceEnd: "2026-07-26",
    balanceFiled: "2026-08"
  },
  MSFT: {
    cik: "0000789019",
    name: "Microsoft",
    model: "Hyperscaler / diversified software + cloud",
    revenueTag: "RevenueFromContractWithCustomerExcludingAssessedTax",
    costTag: "CostOfGoodsAndServicesSold",
    daTag: "Depreciation",
    daOverride: { fy: 38534, ytd: 11744, ytdPrior: 8147, note: "cash-flow 'Depreciation, amortization, and other' (Q1 FY2027 / Q1 FY2026 / FY2026)" },
    liquidityTags: ["ShortTermInvestments"],
    latest: { start: "2026-07-01", end: "2026-09-30", filed: "2026-10" },
    prior: { start: "2025-07-01", end: "2025-09-30", filed: "2026-10" },
    ytd: { start: "2026-07-01", end: "2026-09-30", filed: "2026-10" },
    ytdPrior: { start: "2025-07-01", end: "2025-09-30", filed: "2026-10" },
    fy: { start: "2025-07-01", end: "2026-06-30", filed: "2026-07" },
    balanceEnd: "2026-09-30",
    balanceFiled: "2026-10"
  }
};

const factsByCompany = {};
const calculations = [];
const qualitative = {};

function calc(id, formula, inputs, unit, note, evidence = "DERIVED") {
  const substituted = formula.replace(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g, key => {
    if (!Object.hasOwn(inputs, key)) throw new Error(`missing input ${key} for ${id}`);
    return String(inputs[key]);
  });
  const result = evaluateExpression(substituted);
  calculations.push({ id, formula, inputs, value: result.value, unit, note, evidence });
  return result.value;
}

for (const [ticker, company] of Object.entries(companies)) {
  const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${company.cik}.json`;
  const payload = await (await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } })).json();
  const gaap = payload.facts?.["us-gaap"] || {};
  const selected = { income: {}, cash: {}, balance: {}, ratio: {} };

  function fact(concept, period, { start = null, instant = false } = {}) {
    const rows = Object.values(gaap[concept]?.units || {}).flat();
    const row = rows.find(item =>
      item.end === period.end &&
      (instant ? item.form === "10-Q" : true) &&
      (instant || item.start === period.start) &&
      String(item.filed).startsWith(period.filed)
    );
    if (!row) throw new Error(`missing ${ticker} ${concept} ${period.start || ""}..${period.end} filed ${period.filed}`);
    return { concept, start: row.start ?? null, end: row.end, form: row.form, filed: row.filed, val: row.val, sourceUrl: url };
  }

  function optional(concept, period, opts) {
    try { return fact(concept, period, opts); } catch { return null; }
  }

  const latest = {
    revenue: fact(company.revenueTag, company.latest),
    cost: fact(company.costTag, company.latest),
    operatingIncome: fact("OperatingIncomeLoss", company.latest),
    netIncome: fact("NetIncomeLoss", company.latest)
  };
  const prior = {
    revenue: fact(company.revenueTag, company.prior),
    cost: fact(company.costTag, company.prior),
    operatingIncome: fact("OperatingIncomeLoss", company.prior),
    netIncome: fact("NetIncomeLoss", company.prior)
  };
  const ytd = {
    revenue: fact(company.revenueTag, company.ytd),
    cost: fact(company.costTag, company.ytd),
    ocf: fact("NetCashProvidedByUsedInOperatingActivities", company.ytd),
    capex: ticker === "NVDA"
      ? fact("PaymentsToAcquireProductiveAssets", company.ytd)
      : fact("PaymentsToAcquirePropertyPlantAndEquipment", company.ytd),
    da: fact(company.daTag, company.ytd)
  };
  const ytdPrior = {
    revenue: fact(company.revenueTag, company.ytdPrior),
    cost: fact(company.costTag, company.ytdPrior),
    ocf: fact("NetCashProvidedByUsedInOperatingActivities", company.ytdPrior),
    capex: ticker === "NVDA"
      ? fact("PaymentsToAcquireProductiveAssets", company.ytdPrior)
      : fact("PaymentsToAcquirePropertyPlantAndEquipment", company.ytdPrior),
    da: fact(company.daTag, company.ytdPrior)
  };
  const fy = {
    revenue: fact(company.revenueTag, company.fy),
    cost: fact(company.costTag, company.fy),
    ocf: fact("NetCashProvidedByUsedInOperatingActivities", company.fy),
    capex: ticker === "NVDA"
      ? fact("PaymentsToAcquireProductiveAssets", company.fy)
      : fact("PaymentsToAcquirePropertyPlantAndEquipment", company.fy),
    da: fact(company.daTag, company.fy)
  };
  const balance = {
    cash: fact("CashAndCashEquivalentsAtCarryingValue", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true }),
    equity: fact("StockholdersEquity", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true }),
    assets: fact("Assets", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true }),
    ppeNet: fact("PropertyPlantAndEquipmentNet", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true }),
    operatingLease: optional("OperatingLeaseLiability", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true }),
    financeLease: optional("FinanceLeaseLiability", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true }),
    inventory: optional("InventoryNet", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true }),
    rpo: optional("RevenueRemainingPerformanceObligation", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true }),
    restrictedCurrent: optional("RestrictedCashAndCashEquivalentsAtCarryingValue", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true }),
    restrictedNoncurrent: optional("RestrictedCashAndCashEquivalentsNoncurrent", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true }),
    shortTermInvestments: optional(company.liquidityTags?.[0], { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true })
  };
  // CRWV: the XBRL DebtInstrumentCarryingAmount (47,505) does not reconcile to the
  // balance-sheet debt lines (46,873); use the reconciled balance-sheet total and
  // keep the tag value only as a warning record.
  // CRWV: the XBRL DebtInstrumentCarryingAmount (47,505) does not reconcile to the
  // balance-sheet debt lines (46,873); use the reconciled balance-sheet total and
  // keep the tag value only as a warning record.
  // MSFT: DebtInstrumentCarryingAmount is FACE VALUE (41,269); carrying value is
  // current + non-current long-term debt (35,481). Use carrying value for net debt.
  let debt;
  let debtFace;
  if (ticker === "CRWV") {
    debt = { concept: "balance-sheet debt lines", end: company.balanceEnd, form: "10-Q", filed: company.balanceFiled + "-12", val: 46_873_000_000, sourceUrl: "https://www.sec.gov/Archives/edgar/data/1769628/000176962826000465/crwv-20260930.htm" };
    debtFace = fact("DebtInstrumentCarryingAmount", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true });
  } else if (ticker === "NVDA") {
    debt = fact("LongTermDebt", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true });
    debtFace = debt;
  } else {
    const current = fact("LongTermDebtCurrent", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true });
    const noncurrent = fact("LongTermDebtNoncurrent", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true });
    debt = { concept: "LongTermDebtCurrent + LongTermDebtNoncurrent", end: company.balanceEnd, form: "10-Q", filed: company.balanceFiled, val: current.val + noncurrent.val, sourceUrl: url, components: [current, noncurrent] };
    debtFace = fact("DebtInstrumentCarryingAmount", { end: company.balanceEnd, filed: company.balanceFiled }, { instant: true });
  }

  selected.income = { latest, prior, ytd, ytdPrior, fy };
  selected.cash = { ytd, ytdPrior, fy, daOverride: company.daOverride || null };
  selected.balance = { ...balance, debt, debtFace };
  factsByCompany[ticker] = selected;

  const ttm = {
    revenue: calc(`${ticker}_ttm_revenue_m`, "fy + ytd - ytdprior", { fy: fy.revenue.val / 1e6, ytd: ytd.revenue.val / 1e6, ytdprior: ytdPrior.revenue.val / 1e6 }, "USD million", "TTM = FY + YTD - prior YTD"),
    cost: calc(`${ticker}_ttm_cost_m`, "fy + ytd - ytdprior", { fy: fy.cost.val / 1e6, ytd: ytd.cost.val / 1e6, ytdprior: ytdPrior.cost.val / 1e6 }, "USD million", "TTM cost"),
    ocf: calc(`${ticker}_ttm_ocf_m`, "fy + ytd - ytdprior", { fy: fy.ocf.val / 1e6, ytd: ytd.ocf.val / 1e6, ytdprior: ytdPrior.ocf.val / 1e6 }, "USD million", "TTM operating cash flow"),
    capex: calc(`${ticker}_ttm_capex_m`, "fy + ytd - ytdprior", { fy: fy.capex.val / 1e6, ytd: ytd.capex.val / 1e6, ytdprior: ytdPrior.capex.val / 1e6 }, "USD million", "TTM capex (cash)"),
    da: calc(`${ticker}_ttm_da_m`, "fy + ytd - ytdprior", { fy: (company.daOverride?.fy ?? fy.da.val / 1e6), ytd: (company.daOverride?.ytd ?? ytd.da.val / 1e6), ytdprior: (company.daOverride?.ytdPrior ?? ytdPrior.da.val / 1e6) }, "USD million", `TTM D&A; basis: ${company.daOverride?.note || company.daTag}`)
  };
  ttm.windowStart = ticker === "NVDA" ? "2025-07-28" : "2025-10-01";
  ttm.windowEnd = ticker === "NVDA" ? "2026-07-26" : "2026-09-30";
  ttm.periodNote = ticker === "NVDA" ? "TTM window shifted ~2 months earlier than CRWV/MSFT" : "TTM window aligned with CRWV/MSFT";
  ttm.grossProfit = calc(`${ticker}_ttm_gross_profit_m`, "rev - cost", { rev: ttm.revenue, cost: ttm.cost }, "USD million", "TTM gross profit proxy");
  ttm.fcf = calc(`${ticker}_ttm_fcf_m`, "ocf - capex", { ocf: ttm.ocf, capex: ttm.capex }, "USD million", "TTM FCF = OCF - cash capex; not FCFF");
  ttm.grossMarginPct = calc(`${ticker}_ttm_gross_margin_pct`, "gp / rev * 100", { gp: ttm.grossProfit, rev: ttm.revenue }, "%", "TTM gross margin");
  // TTM operating income is only computed when the FY/YTD operating-income facts are available.
  const fyOp = optional("OperatingIncomeLoss", company.fy);
  const ytdOp = optional("OperatingIncomeLoss", company.ytd);
  const ytdPriorOp = optional("OperatingIncomeLoss", company.ytdPrior);
  if (fyOp && ytdOp && ytdPriorOp) {
    selected.income.fy.operatingIncome = fyOp;
    selected.income.ytd.operatingIncome = ytdOp;
    selected.income.ytdPrior.operatingIncome = ytdPriorOp;
    ttm.op = calc(`${ticker}_ttm_operating_income_m`, "fy + ytd - ytdprior", { fy: fyOp.val / 1e6, ytd: ytdOp.val / 1e6, ytdprior: ytdPriorOp.val / 1e6 }, "USD million", "TTM operating income");
    ttm.opMarginPct = calc(`${ticker}_ttm_op_margin_pct_final`, "op / rev * 100", { op: ttm.op, rev: ttm.revenue }, "%", "TTM operating margin");
  }
  ttm.fcfMarginPct = calc(`${ticker}_ttm_fcf_margin_pct`, "fcf / rev * 100", { fcf: ttm.fcf, rev: ttm.revenue }, "%", "TTM FCF margin");
  ttm.capexIntensityPct = calc(`${ticker}_ttm_capex_intensity_pct`, "capex / rev * 100", { capex: ttm.capex, rev: ttm.revenue }, "%", "TTM cash capex / revenue");
  ttm.ocfCoveragePct = calc(`${ticker}_ttm_ocf_coverage_pct`, "ocf / capex * 100", { ocf: ttm.ocf, capex: ttm.capex }, "%", "TTM OCF / cash capex");
  ttm.daToRevenuePct = calc(`${ticker}_ttm_da_to_revenue_pct`, "da / rev * 100", { da: ttm.da, rev: ttm.revenue }, "%", "TTM D&A / revenue");
  ttm.revenuePerPpeX = calc(`${ticker}_ttm_revenue_per_net_ppe_x`, "rev / ppe", { rev: ttm.revenue, ppe: balance.ppeNet.val / 1e6 }, "x", "TTM revenue / period-end net PP&E");

  const quarter = {
    revenueGrowthPct: calc(`${ticker}_q_revenue_growth_pct`, "(r - rp) / rp * 100", { r: latest.revenue.val / 1e6, rp: prior.revenue.val / 1e6 }, "%", "latest quarter vs prior-year quarter"),
    grossMarginPct: calc(`${ticker}_q_gross_margin_pct`, "(r - c) / r * 100", { r: latest.revenue.val / 1e6, c: latest.cost.val / 1e6 }, "%", "latest quarter gross margin"),
    opMarginPct: calc(`${ticker}_q_op_margin_pct`, "op / r * 100", { op: latest.operatingIncome.val / 1e6, r: latest.revenue.val / 1e6 }, "%", "latest quarter operating margin"),
    netMarginPct: calc(`${ticker}_q_net_margin_pct`, "ni / r * 100", { ni: latest.netIncome.val / 1e6, r: latest.revenue.val / 1e6 }, "%", "latest quarter net margin"),
    capexIntensityPct: null,
    fcfMarginPct: null
  };
  // Quarterly cash flow is not tagged for every filer; only compute when exact
  // quarter OCF/capex facts exist.
  const qOcf = optional("NetCashProvidedByUsedInOperatingActivities", company.latest);
  const qCapex = optional(ticker === "NVDA" ? "PaymentsToAcquireProductiveAssets" : "PaymentsToAcquirePropertyPlantAndEquipment", company.latest);
  if (qOcf && qCapex) {
    quarter.ocf = qOcf.val / 1e6;
    quarter.capex = qCapex.val / 1e6;
    quarter.fcf = calc(`${ticker}_q_fcf_m`, "ocf - capex", { ocf: quarter.ocf, capex: quarter.capex }, "USD million", "latest quarter FCF");
    quarter.capexIntensityPct = calc(`${ticker}_q_capex_intensity_pct`, "capex / rev * 100", { capex: quarter.capex, rev: latest.revenue.val / 1e6 }, "%", "latest quarter cash capex / revenue");
    quarter.fcfMarginPct = calc(`${ticker}_q_fcf_margin_pct`, "fcf / rev * 100", { fcf: quarter.fcf, rev: latest.revenue.val / 1e6 }, "%", "latest quarter FCF margin");
  }

  const financialDebt = debt.val / 1e6;
  const financeLease = (balance.financeLease?.val ?? 0) / 1e6;
  const operatingLease = (balance.operatingLease?.val ?? 0) / 1e6;
  const cash = balance.cash.val / 1e6;
  const shortTermInvestments = (balance.shortTermInvestments?.val ?? 0) / 1e6;
  const liquidity = calc(`${ticker}_liquidity_m`, "cash + sti", { cash, sti: shortTermInvestments }, "USD million", "cash + short-term investments/marketable debt securities; excludes equity securities");
  const equity = balance.equity.val / 1e6;
  const netDebt = calc(`${ticker}_net_financial_debt_m`, "debt + fin - liq", { debt: financialDebt, fin: financeLease, liq: liquidity }, "USD million", "financial debt + finance lease - liquidity; negative = net cash");
  const leaseAdjustedNetDebt = calc(`${ticker}_lease_adjusted_net_debt_m`, "debt + fin + op - liq", { debt: financialDebt, fin: financeLease, op: operatingLease, liq: liquidity }, "USD million", "all leases - liquidity; negative = net cash");
  const leaseAdjustedNetDebtToEquity = calc(`${ticker}_lease_adjusted_net_debt_to_equity_x`, "nd / eq", { nd: leaseAdjustedNetDebt, eq: equity }, "x", "lease-adjusted net debt / equity; negative = net cash");
  const grossDebtToEquity = calc(`${ticker}_gross_debt_to_equity_x`, "gd / eq", { gd: financialDebt + financeLease + operatingLease, eq: equity }, "x", "gross debt + all leases / equity; not net of cash");
  const rpo = balance.rpo?.val ? balance.rpo.val / 1e6 : null;
  const rpoToRevenue = rpo == null ? null : calc(`${ticker}_rpo_to_ttm_revenue_x`, "rpo / rev", { rpo, rev: ttm.revenue }, "x", "period-end RPO / TTM revenue");

  calculations.push({
    id: `${ticker}_period_alignment`,
    formula: null,
    inputs: null,
    value: null,
    unit: "date",
    note: `latest quarter ${company.latest.start}..${company.latest.end}; balance ${company.balanceEnd}`,
    evidence: "PUBLIC_DOCUMENTED"
  });

  factsByCompany[ticker].derived = {
    quarter,
    ttm,
    balanceMetrics: {
      financialDebt,
      financeLease: balance.financeLease ? financeLease : null,
      financeLeaseForCalc: financeLease,
      financeLeaseBasis: balance.financeLease ? "reported" : "not_tagged; 0 used only in arithmetic => net debt is a lower bound",
      operatingLease,
      cash,
      shortTermInvestments,
      liquidity,
      liquidityBasis: "cash + short-term investments/marketable debt securities; excludes equity securities",
      debtFace: debtFace.val / 1e6,
      debtBasis: debt.concept,
      equity,
      netDebt,
      netCash: netDebt < 0,
      leaseAdjustedNetDebt,
      leaseAdjustedNetDebtToEquity,
      grossDebtToEquity,
      rpo,
      rpoToRevenue
    }
  };
}

// ----- Transcribed segment / qualitative facts (10-Q text, not XBRL single tags) -----
qualitative.CRWV = {
  sourceUrl: "https://www.sec.gov/Archives/edgar/data/1769628/000176962826000465/crwv-20260930.htm",
  purePlay: true,
  takeOrPayPct: 98,
  customerConcentrationPct: [30, 24],
  customerConcentrationPriorTopOnePct: 67,
  rpoSchedulePct: { within24m: 36, months25to48: 38, remainder: 26 },
  rpoWeightedDurationYears: 5,
  technologyEquipmentLifeYears: 6,
  dataCenterEquipmentLifeYearsMax: 12,
  constructionInProgressUsdM: 9_339,
  nonCashPpeAdditions9mUsdM: 11_833,
  operatingLeaseRouAdditions9mUsdM: 10_865,
  financeLeaseRouAdditions9mUsdM: 432,
  financeLeasePrincipalPaid9mUsdM: 37,
  capitalizedInterest9mUsdM: 230
};
qualitative.NVDA = {
  sourceUrl: "https://www.sec.gov/Archives/edgar/data/1045810/000104581026000075/nvda-20260726.htm",
  dataCenterRevenueUsdM: 89_023,
  dataCenterPriorUsdM: 41_096,
  dataCenterSharePct: null,
  hyperscaleRevenueUsdM: 48_710,
  hyperscalePriorUsdM: 24_168,
  aiCloudsIndustrialEnterpriseUsdM: 40_313,
  aiCloudsPriorUsdM: 16_928,
  edgeComputingUsdM: 7_198,
  edgePriorUsdM: 5_647,
  note: "Data Center is 92.5% of total revenue; within it, hyperscale and AI clouds/industrial/enterprise are separately disclosed. This is the closest available split between buyers of compute."
};
qualitative.MSFT = {
  sourceUrl: "https://www.sec.gov/Archives/edgar/data/789019/000119312526436133/msft-20260930.htm",
  segmentRecast: "September 2026: new segments Agents and Infra / Devices and Consumer; prior periods recast.",
  agentsAndInfraRevenueUsdM: 76_795,
  agentsAndInfraCostUsdM: 23_887,
  agentsAndInfraOpexUsdM: 12_350,
  agentsAndInfraOperatingIncomeUsdM: 40_558,
  devicesRevenueUsdM: 15_484,
  devicesOperatingIncomeUsdM: 5_357,
  microsoftCloudRevenueUsdM: 63_900,
  microsoftCloudPriorUsdM: 49_100,
  commercialRpoUsdM: 677_000,
  totalRpoUsdM: 683_000,
  rpoWeightedDurationYears: 2.3,
  rpoWithin12mPct: 30,
  financeLeaseRouAdditionsQ1UsdM: 5_192,
  operatingLeaseRouAdditionsQ1UsdM: 6_523,
  note: "Agents and Infra bundles Azure (GPU and non-GPU), Microsoft 365 cloud, and agents. It is not a pure AI segment; group and segment financials must not be treated as AI-only economics."
};
qualitative.NVDA.dataCenterSharePct = qualitative.NVDA.dataCenterRevenueUsdM / 96_221 * 100;

const alignment = {
  CRWV: { latestQuarter: "2026-07-01..2026-09-30", fiscalLabel: "Q3 2026", offsetVsCalendarQ3: 0 },
  MSFT: { latestQuarter: "2026-07-01..2026-09-30", fiscalLabel: "Q1 FY2027", offsetVsCalendarQ3: 0 },
  NVDA: { latestQuarter: "2026-04-27..2026-07-26", fiscalLabel: "Q2 FY2027", offsetVsCalendarQ3: -2 },
  note: "CRWV and MSFT cover calendar Q3 2026. NVIDIA's latest filed 10-Q ends 2026-07-26, roughly two months earlier; SEC submissions checked 2026-12-09 show no Q3 FY2027 10-Q (the 2026-11-22 8-K is a management change). TTM windows are also shifted for NVIDIA. Do not rank companies as if periods were identical."
};
const dataGaps = [
  "GPU utilization: none of the three discloses fleet-level utilization.",
  "Effective compute / GPU-hours: none discloses sellable or sold GPU-hours in XBRL or MD&A.",
  "Token revenue and token cost: none discloses token-level pricing or cost.",
  "Contract-level margin: CRWV discloses RPO and take-or-pay share, not contract gross margin.",
  "Cost of capital / WACC: not disclosed; interest rates on individual facilities are disclosed, equity cost is not.",
  "Asset economic life: CRWV discloses accounting lives (technology equipment 6 years), not realized secondary-market or redeployment value.",
  "Microsoft AI-only revenue: not separable; Agents and Infra includes non-AI cloud and software.",
  "NVIDIA AI-only margin: Data Center revenue is disclosed, but Data Center gross margin is not."
];

const output = {
  generatedAt: retrievedAt,
  evidence: "PUBLIC_DOCUMENTED + DERIVED",
  sources: Object.fromEntries(Object.entries(companies).map(([ticker, c]) => [ticker, `https://data.sec.gov/api/xbrl/companyfacts/CIK${c.cik}.json`])),
  alignment,
  companies: Object.fromEntries(Object.entries(companies).map(([ticker, c]) => [ticker, { name: c.name, model: c.model, ...factsByCompany[ticker] }])),
  qualitative,
  calculations,
  dataGaps,
  limitations: [
    "XBRL tags differ by filer; revenue/capex concepts are matched by economic meaning, not by identical tag names.",
    "CRWV debt uses reconciled balance-sheet lines (46,873), not DebtInstrumentCarryingAmount (47,505).",
    "MSFT debt uses carrying value 35,481 (current 4,391 + non-current 31,090); DebtInstrumentCarryingAmount 41,269 is face value and is recorded separately as debtFace. Finance lease liabilities 70,973 are separate and added.",
    "NVDA has no separately tagged finance lease liability at 2026-07-26; it is not asserted as zero. Net debt is a lower bound (net cash is understated if finance leases exist).",
    "Liquidity = cash + short-term investments/marketable debt securities; NVDA includes 34,143 of marketable debt securities; NVDA's 42,783 marketable equity securities are excluded.",
    "MSFT D&A uses the cash-flow line 'Depreciation, amortization, and other' (cash.daOverride: 38,534 / 11,744 / 8,147 => 42,131 TTM), not the Depreciation tag in income.*.da (38,300). Downstream must use daOverride.",
    "CRWV liquidity includes 62 of marketable securities; the D01 audit uses cash only (62,097 vs 62,035 here).",
    "TTM is a rolling 12-month window, not a forecast; NVIDIA's window ends two months earlier.",
    "No unit-level AI variables (GPU utilization, GPU-hour price, token economics) are available; all cross-company statements are accounting-structure statements."
  ]
};
await writeFile(new URL("./companies.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({
  companies: Object.keys(output.companies),
  calculations: calculations.length,
  alignment
}, null, 2));
