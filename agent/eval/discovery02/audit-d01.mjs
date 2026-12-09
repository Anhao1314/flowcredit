/*
 * agent/eval/discovery02/audit-d01.mjs — Discovery 01 经济口径纠偏（有限审计）
 *
 * 不做什么（硬约束）：
 *   1. 只审 Discovery 01 已落盘的 CoreWeave 事实、计算与解释；不重做整份研究。
 *   2. 不把“口径修正”写成新的经济结论；修正只说明原记录哪里不成立、成立到什么程度。
 *   3. 不联网、不调用模型；所有新增事实均从已下载的 10-Q/10-K 原文转录并标注 URL。
 *   4. 不删除 Discovery 01 的失败记录；本审计只追加更正视图。
 */
import { readFile, writeFile } from "node:fs/promises";
import { evaluateExpression } from "../../src/calculation.js";

const d01 = JSON.parse(await readFile(new URL("../discovery01/coreweave-research.json", import.meta.url), "utf8"));
const get = id => {
  const item = (d01.calculations || []).find(row => row.id === id);
  if (!item) throw new Error(`missing discovery01 calculation ${id}`);
  return item.value;
};

const source = {
  q3_2026: "https://www.sec.gov/Archives/edgar/data/1769628/000176962826000465/crwv-20260930.htm",
  k_2025: "https://www.sec.gov/Archives/edgar/data/1769628/000176962826000104/crwv-20251231.htm",
  facts: "https://data.sec.gov/api/xbrl/companyfacts/CIK0001769628.json"
};

// Balance-sheet debt lines are transcribed from the 2026-09-30 10-Q balance sheet
// (USD millions). The debt note reconciles to the same total: recourse 41,600 net +
// non-recourse 5,273 net = 46,873.
const debtLines = {
  recourseCurrent: 9_183,
  nonRecourseCurrent: 1_389,
  recourseNonCurrent: 32_417,
  nonRecourseNonCurrent: 3_884,
  financeLease: 649,
  operatingLease: 18_697,
  cashUnrestricted: 4_122,
  restrictedCurrent: 1_405,
  restrictedNonCurrent: 877,
  equity: 4_025
};
// 9M 2026 cash-flow supplement / PP&E note (USD millions).
const investment = {
  cashCapex: 23_558,
  nonCashPpeAdditions: 11_833,
  operatingLeaseRouAdditions: 10_865,
  financeLeaseRouAdditions: 432,
  financeLeasePrincipalPaid: 37,
  capitalizedInterest: 230,
  ocf: 5_638
};
const prior = {
  cashCapex: 6_249,
  nonCashPpeAdditions: 4_837,
  operatingLeaseRouAdditions: 2_323,
  financeLeaseRouAdditions: 0,
  ocf: 1_499
};
const rpo = { total: 132_300, near24mPct: 36, months25to48Pct: 38, maxMonths: 86, q3Revenue: 3_661 };
const maturities = { remainder2026: 2_433, year2027: 10_974 };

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

const debtBalanceSheet = calc(
  "debt_balance_sheet_total_m",
  "rc + nrc + rnc + nnc",
  {
    rc: debtLines.recourseCurrent,
    nrc: debtLines.nonRecourseCurrent,
    rnc: debtLines.recourseNonCurrent,
    nnc: debtLines.nonRecourseNonCurrent
  },
  "USD million",
  "10-Q balance sheet debt lines; reconciles to debt note (46,873)"
);
const debtWithFinanceLease = calc(
  "debt_plus_finance_lease_m",
  "debt + fin",
  { debt: debtBalanceSheet, fin: debtLines.financeLease },
  "USD million",
  "financial debt + finance lease; operating lease excluded"
);
const debtWithAllLeases = calc(
  "debt_plus_all_leases_m",
  "debt + fin + op",
  { debt: debtBalanceSheet, fin: debtLines.financeLease, op: debtLines.operatingLease },
  "USD million",
  "financial debt + finance lease + operating lease"
);
const xbrlOverstatement = calc(
  "xbrl_debt_over_balance_sheet_m",
  "tagged - bs",
  { tagged: 47_505, bs: debtBalanceSheet },
  "USD million",
  "DebtInstrumentCarryingAmount (47,505) minus balance-sheet debt (46,873)"
);
const doubleCount = calc(
  "d01_double_counted_debt_m",
  "tagged + fin - (bs + fin)",
  { tagged: 47_505, fin: debtLines.financeLease, bs: debtBalanceSheet },
  "USD million",
  "D01 added finance lease to the tagged debt; the tagged figure already overlaps it by ~632"
);
const netDebtCorrected = calc(
  "net_debt_corrected_m",
  "dbf + op - cash",
  { dbf: debtWithFinanceLease, op: debtLines.operatingLease, cash: debtLines.cashUnrestricted },
  "USD million",
  "lease-adjusted net debt using unrestricted cash only"
);
const netDebtD01 = calc("net_debt_d01_m", "d01", { d01: get("net_debt_bn") * 1000 }, "USD million", "Discovery 01 net debt");
const netDebtUnderstatement = calc(
  "net_debt_understatement_m",
  "corrected - d01",
  { corrected: netDebtCorrected, d01: netDebtD01 },
  "USD million",
  "positive means D01 understated net debt"
);
const debtEquityCorrected = calc(
  "debt_to_equity_corrected_x",
  "dall / eq",
  { dall: debtWithAllLeases, eq: debtLines.equity },
  "x",
  "all leases / equity"
);
const financialDebtEquity = calc(
  "financial_debt_to_equity_x",
  "dbf / eq",
  { dbf: debtWithFinanceLease, eq: debtLines.equity },
  "x",
  "financial debt + finance lease / equity"
);

const annualizedRevenue = calc(
  "annualized_q3_revenue_m",
  "q3 * 4",
  { q3: rpo.q3Revenue },
  "USD million",
  "Q3 2026 revenue x 4; not a forecast"
);
const rpoTotalMultiple = calc(
  "rpo_total_to_annualized_revenue_x",
  "rpo / annual",
  { rpo: rpo.total, annual: annualizedRevenue },
  "x",
  "total RPO / current annual run-rate revenue"
);
const rpoNear24m = calc(
  "rpo_near_24m_m",
  "rpo * pct / 100",
  { rpo: rpo.total, pct: rpo.near24mPct },
  "USD million",
  "36% of RPO expected within 24 months"
);
const rpoNear24mMultiple = calc(
  "rpo_near_24m_to_annualized_revenue_x",
  "near / annual",
  { near: rpoNear24m, annual: annualizedRevenue },
  "x",
  "this is a multiple of one year's revenue, NOT a number of years"
);
const rpoNear24mCoverage = calc(
  "rpo_near_24m_coverage_of_two_year_revenue_x",
  "near / (annual * 2)",
  { near: rpoNear24m, annual: annualizedRevenue },
  "x",
  "near-24m RPO divided by two years of current run-rate revenue"
);
const impliedAverageRevenue = calc(
  "implied_average_revenue_next_24m_m",
  "near / 2",
  { near: rpoNear24m },
  "USD million/year",
  "average revenue implied by recognizing near-24m RPO evenly over 24 months"
);
const impliedGrowth = calc(
  "implied_average_revenue_growth_vs_run_rate_pct",
  "(avg / annual - 1) * 100",
  { avg: impliedAverageRevenue, annual: annualizedRevenue },
  "%",
  "growth implied by RPO schedule if recognized evenly"
);
const rpoAtCurrentRunRateMonths = calc(
  "rpo_near_24m_at_current_run_rate_months",
  "near / annual * 12",
  { near: rpoNear24m, annual: annualizedRevenue },
  "months",
  "hypothetical duration if revenue stayed at current run-rate; contradicts the 24-month schedule"
);

const due12m = calc(
  "next_12m_principal_estimate_m",
  "rem + year * 9 / 12",
  { rem: maturities.remainder2026, year: maturities.year2027 },
  "USD million",
  "same uniform-distribution assumption as Discovery 01"
);
const due12mLow = calc("next_12m_principal_low_m", "rem", { rem: maturities.remainder2026 }, "USD million", "2027 payments all after month 12");
const due12mHigh = calc(
  "next_12m_principal_high_m",
  "rem + year",
  { rem: maturities.remainder2026, year: maturities.year2027 },
  "USD million",
  "2027 payments all within month 12"
);
const dueToCashCorrected = calc(
  "due_12m_to_unrestricted_cash_x",
  "due / cash",
  { due: due12m, cash: debtLines.cashUnrestricted },
  "x",
  "uses unrestricted cash only"
);
const dueToCashD01 = calc(
  "due_12m_to_total_cash_x",
  "due / total",
  { due: due12m, total: get("cash_including_restricted_bn") * 1000 },
  "x",
  "D01 denominator included restricted cash"
);

const totalInvestment = calc(
  "total_capacity_investment_9m_m",
  "capex + noncash + oprou + finrou",
  {
    capex: investment.cashCapex,
    noncash: investment.nonCashPpeAdditions,
    oprou: investment.operatingLeaseRouAdditions,
    finrou: investment.financeLeaseRouAdditions
  },
  "USD million",
  "cash capex + non-cash PP&E additions + lease ROU additions"
);
const ocfCoverageCash = calc(
  "ocf_coverage_cash_capex_pct",
  "ocf / capex * 100",
  { ocf: investment.ocf, capex: investment.cashCapex },
  "%",
  "Discovery 01 basis"
);
const ocfCoverageTotal = calc(
  "ocf_coverage_total_investment_pct",
  "ocf / total * 100",
  { ocf: investment.ocf, total: totalInvestment },
  "%",
  "total capacity investment basis"
);
const fundingGapTotal = calc(
  "funding_gap_total_investment_9m_m",
  "ocf - total",
  { ocf: investment.ocf, total: totalInvestment },
  "USD million",
  "negative = external financing need before working capital"
);
const priorTotalInvestment = calc(
  "prior_total_capacity_investment_9m_m",
  "capex + noncash + oprou + finrou",
  {
    capex: prior.cashCapex,
    noncash: prior.nonCashPpeAdditions,
    oprou: prior.operatingLeaseRouAdditions,
    finrou: prior.financeLeaseRouAdditions
  },
  "USD million",
  "9M 2025 on the same basis"
);
const priorCoverageTotal = calc(
  "prior_ocf_coverage_total_investment_pct",
  "ocf / total * 100",
  { ocf: prior.ocf, total: priorTotalInvestment },
  "%",
  "9M 2025"
);
const priorGapTotal = calc(
  "prior_funding_gap_total_investment_9m_m",
  "ocf - total",
  { ocf: prior.ocf, total: priorTotalInvestment },
  "USD million",
  "9M 2025"
);
const adjustedFcf = calc(
  "fcf_after_finance_lease_principal_m",
  "ocf - capex - finpay",
  { ocf: investment.ocf, capex: investment.cashCapex, finpay: investment.financeLeasePrincipalPaid },
  "USD million",
  "cash FCF after finance-lease principal; still excludes non-cash investment"
);
const daRate = calc(
  "annualized_da_to_gross_ppe_pct",
  "da * 4 / 3 / ppe * 100",
  { da: 4_429, ppe: 64_554 },
  "%",
  "9M D&A annualized / gross PP&E; blended accounting rate"
);
const interestCoverQ3 = calc(
  "q3_ebit_to_interest_x",
  "ebit / interest",
  { ebit: 207, interest: 769 },
  "x",
  "Q3 2026 operating income / interest expense on debt"
);
const cashInterestGap = calc(
  "net_interest_expense_minus_cash_interest_m",
  "net - paid",
  { net: 2_022, paid: 1_339 },
  "USD million",
  "9M 2026; gap includes capitalized and non-cash interest"
);

const findings = [];
function finding(id, severity, kind, claim, correction, evidence, implication) {
  findings.push({ id, severity, kind, claim, correction, evidence, implication });
}

finding(
  "RPO-1",
  "high",
  "interpretation",
  "D01: “RPO 覆盖约 3.25 年收入”；表内把“近 24 个月 RPO / 年化 Q3 收入 = 3.25x”写成覆盖年限。",
  `3.25x 是“近 24 个月 RPO 相当于当前一年收入的倍数”，不是 3.25 年覆盖。该 47.63B 按披露的 36% 在 24 个月内确认，折算平均 23.81B/年，是当前年化收入 14.64B 的 1.63x。/ 若收入不增长，47.63B 才相当于 39 个月；这与“24 个月内确认”的披露相矛盾，说明 RPO 时间表隐含收入增长，而不是“覆盖 3.25 年”。`,
  `${source.q3_2026}（RPO 表：36% / 38% / 其余；Q3 收入 3,661）`,
  "把“合同额倍数”改称“近 24 个月确认额 / 当前年化收入”；不得再写“覆盖 3.25 年”。总 RPO 9.03x 也只能称合同久期，不是现金覆盖。"
);
finding(
  "RPO-2",
  "medium",
  "definition",
  "D01: “RPO 覆盖约 3.25 年收入”被用于支持“需求可见度强”。",
  "需求可见度结论仍可成立，但证据应改为：98% take-or-pay、近 24 个月确认 47.63B、客户集中度 30%+24%、合同加权久期约 5 年（FY2025 10-K）。RPO 本身不是现金，也不证明合同毛利。",
  `${source.k_2025}（加权合同久期约五年）；${source.q3_2026}（98% take-or-pay；前两大客户 30%/24%）`,
  "保留“需求可见”，删除“覆盖 3.25 年”；把合同质量与客户信用列为未验证。"
);
finding(
  "CASH-1",
  "high",
  "calculation",
  "D01: net debt 60.447B，用“现金（含受限）6.404B”扣减；12 个月到期本金/现金 = 1.67x。",
  `受限现金 2.282B（1.405 流动 + 0.877 非流动）不能用于一般偿债；按不受限现金 4.122B，调整后净债务 62.097B（含经营租赁），12 个月到期本金/不受限现金 = ${dueToCashCorrected.toFixed(2)}x。`,
  `${source.q3_2026}（受限现金附注；现金 4,122；受限 1,405 + 877）`,
  "D01 的 1.67x 应改为 2.59x（若仅用现金）；这是流动性表述，不是违约预测。"
);
finding(
  "DEBT-1",
  "medium",
  "calculation",
  "D01: total debt + leases 66.851B；把 XBRL DebtInstrumentCarryingAmount 47.505B 与融资租赁 0.649B 相加。",
  `资产负债表债务合计 46.873B；加融资租赁 0.649B = 47.522B；再加经营租赁 18.697B = 66.219B。D01 高估 0.632B，原因是 47.505B 标签值与资产负债表债务已存在重叠。`,
  `${source.q3_2026}（资产负债表债务行；债务附注合计 41,600 + 5,273 = 46,873）`,
  "debt/equity 由 16.61x 改为 16.45x（含全部租赁）；财务债务/权益 11.81x。差异不大，但口径必须可复算。"
);
finding(
  "DEBT-2",
  "high",
  "assumption",
  "D01: 未来 12 个月到期本金 10.6635B，按 2027 年到期额 9/12 均匀分布估算。",
  `这是假设，不是披露事实。若 2027 年还款全部落在第 13 个月之后，12 个月到期仅 2.433B；若全部落在 12 个月内，为 13.407B。区间 ${(due12mLow / 1000).toFixed(3)}–${(due12mHigh / 1000).toFixed(3)}B，点估计 10.6635B 不得当作确定值。`,
  `${source.q3_2026}（债务到期表：2026 剩余 2,433；2027 10,974）`,
  "所有“到期/现金”倍数必须同时给区间或标注 ASSUMPTION；不能用于精确的再融资判断。"
);
finding(
  "INV-1",
  "high",
  "calculation",
  "D01: FCF = OCF − Capex = −17.92B；OCF/Capex = 23.9%。",
  `Capex 23.558B 只是现金口径，未含 11.833B 非现金 PPE 增加、10.865B 经营租赁 ROU、0.432B 融资租赁 ROU。总产能投资 46.688B；OCF 覆盖率 ${ocfCoverageTotal.toFixed(1)}%，资金缺口 ${(fundingGapTotal / 1000).toFixed(2)}B。2025 同期总覆盖率 ${priorCoverageTotal.toFixed(1)}%，缺口 ${(priorGapTotal / 1000).toFixed(2)}B。`,
  `${source.q3_2026}（现金流量表补充：非现金 PPE 增加 11,833；租赁 ROU 10,865 / 432；资本化利息 230）`,
  "“OCF 覆盖 Capex 23.9%”应改为“覆盖现金 Capex 23.9%、覆盖总产能投资 12.1%”；两种口径都保留。"
);
finding(
  "INV-2",
  "medium",
  "interpretation",
  "D01: “OCF/Capex 覆盖率稳定，但资金缺口扩大”被写成结构性特征。",
  `现金口径覆盖率 23.9% vs 24.0%，几乎不变；总产能投资口径 12.1% vs 11.2%，也稳定。真正的变化是规模：现金缺口 −4.75B → −17.92B；总口径缺口 −11.91B → −41.05B。应表述为“覆盖率稳定、绝对缺口随资产扩张而放大”，而不是“覆盖率恶化”。`,
  "同上；9M 2025 与 9M 2026 同口径",
  "纠正因果措辞：不是效率突然恶化，而是同一融资结构被更大资产基数放大。"
);
finding(
  "FCF-1",
  "medium",
  "definition",
  "D01: FCF = OCF − Capex，已标注“不是 FCFF”，但未量化租赁本金与资本化利息。",
  `加回融资租赁本金 37M 后现金 FCF = ${(adjustedFcf / 1000).toFixed(3)}B；资本化利息 230M 已进入 PPE、不在现金 Capex 中。FCF 仍不是 FCFF，也未扣营运资本波动。`,
  `${source.q3_2026}（融资租赁本金 37；资本化利息 230）`,
  "保留 FCF 定义，但报告必须并列“现金 FCF / 总产能投资缺口 / 租赁调整后 FCF”三个口径。"
);
finding(
  "ASSET-1",
  "medium",
  "definition",
  "D01: D&A/收入 53.3%，用来说明会计利润被压缩。",
  `该比率成立，但不能直接推出“资产寿命短”。10-K 披露技术设备 6 年、数据中心设备最长 12 年、软件 3–6 年； blended D&A/ gross PP&E 年化约 ${daRate.toFixed(1)}%，与混合寿命一致。GPU 经济寿命是否短于 6 年，未披露。`,
  `${source.k_2025}（估计可用寿命）；${source.q3_2026}（PP&E 64,554；9M D&A 4,429）`,
  "把“D&A 高”与“资产寿命短”分开；资产寿命是政策参数，不是观测事实。"
);
finding(
  "VALUE-1",
  "high",
  "epistemic",
  "D01: “可测的经济价值为零”（本地模型无账单、无付费证据）。",
  "未观测到付费证据 ≠ 经济价值为零。正确表述是：商业回报为 UNKNOWN；没有付费用户、价格、合同或账单数据，不能把“未测量”写成“零”。",
  "Discovery 01 §7 / 第 263 行",
  "所有“零价值/无价值”措辞改为“未验证/未观测”；这是证据边界，不是修辞。"
);
finding(
  "PERIOD-1",
  "low",
  "definition",
  "D01: 2025 比较列统一取 2026 filing，并记录与原始 10-Q 的 24K–83K 舍入差。",
  "做法可复算；但 2026 filing 的比较列是重述后的四舍五入值，不等同于原始申报。保留差值记录，禁止把两者混用。",
  "Discovery 01 §5.2",
  "跨期比较只用同一 filing 内的列；原始申报只用于核对，不拼接。"
);

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "PUBLIC_DOCUMENTED + OFFLINE_DETERMINISTIC",
  sources: source,
  transcribed: { debtLines, investment, prior, rpo, maturities },
  calculations,
  findings,
  summary: {
    findings: findings.length,
    high: findings.filter(item => item.severity === "high").length,
    medium: findings.filter(item => item.severity === "medium").length,
    low: findings.filter(item => item.severity === "low").length,
    calculations: calculations.length,
    d01RecordedCalculations: (d01.calculations || []).length
  }
};
await writeFile(new URL("./audit-d01.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify(output.summary));
for (const item of findings) console.log(item.severity.toUpperCase(), item.id, "-", item.claim.slice(0, 70));
