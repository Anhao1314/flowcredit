/*
 * agent/eval/discovery02/closeout.mjs — Discovery 02 收尾复核
 *
 * 不做什么（硬约束）：
 *   1. 只复核已落盘的 10-Q/10-K 转录与报告口径；不新抓取、不调用模型。
 *   2. 不把“无法对账”写成“没有重叠”；无法证明的项标 UNKNOWN。
 *   3. 不改变 Discovery 02 的原始记录；本文件只追加收尾结论。
 */
import { readFile, writeFile } from "node:fs/promises";
import { evaluateExpression } from "../../src/calculation.js";

const audit = JSON.parse(await readFile(new URL("./audit-d01.json", import.meta.url), "utf8"));
const companies = JSON.parse(await readFile(new URL("./companies.json", import.meta.url), "utf8"));
const get = id => {
  const item = (audit.calculations || []).find(row => row.id === id);
  if (!item) throw new Error(`missing audit calculation ${id}`);
  return item.value;
};

const calculations = [];
function calc(id, formula, inputs, unit, note, evidence = "DERIVED") {
  const substituted = formula.replace(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g, key => {
    if (!Object.hasOwn(inputs, key)) throw new Error(`missing input ${key} for ${id}`);
    return String(inputs[key]);
  });
  const result = evaluateExpression(substituted);
  calculations.push({ id, formula, inputs, value: result.value, unit, note, evidence });
  return result.value;
}

const investment = {
  cashCapex: 23_558,
  nonCashPpeAdditions: 11_833,
  operatingLeaseRou: 10_865,
  financeLeaseRou: 432,
  financeLeasePrincipalPaid: 37,
  ocf: 5_638,
  grossPpeBeginning: 33_941,
  grossPpeEnding: 64_554
};

const total = calc(
  "closeout_total_investment_m",
  "cash + noncash + opl + finl",
  { cash: investment.cashCapex, noncash: investment.nonCashPpeAdditions, opl: investment.operatingLeaseRou, finl: investment.financeLeaseRou },
  "USD million",
  "same components as D01 INV-1"
);
const totalIfFinanceLeaseOverlap = calc(
  "closeout_total_investment_if_fin_lease_overlap_m",
  "cash + noncash + opl",
  { cash: investment.cashCapex, noncash: investment.nonCashPpeAdditions, opl: investment.operatingLeaseRou },
  "USD million",
  "if the 432 finance-lease ROU is already included in non-cash PPE additions"
);
const cashGap = calc(
  "closeout_cash_financing_gap_m",
  "cash + finpay - ocf",
  { cash: investment.cashCapex, finpay: investment.financeLeasePrincipalPaid, ocf: investment.ocf },
  "USD million",
  "actual cash funding need before working capital/other financing"
);
const totalGap = calc(
  "closeout_total_investment_gap_m",
  "total - ocf",
  { total, ocf: investment.ocf },
  "USD million",
  "total investment minus OCF; includes non-cash liabilities"
);
const nonCashGap = calc(
  "closeout_noncash_financing_m",
  "total - ocf - cashgap",
  { total, ocf: investment.ocf, cashgap: cashGap },
  "USD million",
  "part of total gap funded by non-cash liabilities/leases"
);
const grossPpeReconGap = calc(
  "closeout_gross_ppe_reconciliation_gap_m",
  "begin + cash + noncash + finl - end",
  { begin: investment.grossPpeBeginning, cash: investment.cashCapex, noncash: investment.nonCashPpeAdditions, finl: investment.financeLeaseRou, end: investment.grossPpeEnding },
  "USD million",
  "unexplained gross PP&E difference (disposals/transfers/rounding not disclosed)"
);
const daTotal = calc("closeout_da_total_9m_m", "da", { da: 4_429 }, "USD million", "cash-flow D&A, 9M 2026");
const daPpe = calc("closeout_da_ppe_9m_m", "da", { da: 4_400 }, "USD million", "10-Q PP&E note: 'Depreciation and amortization on property and equipment was $4.4 billion' (rounded)");
const daDifference = calc("closeout_da_difference_m", "total - ppe", { total: daTotal, ppe: daPpe }, "USD million", "total D&A minus PP&E D&A; upper bound due to rounding");
const daPpeToRevenue = calc("closeout_da_ppe_to_revenue_pct", "ppe / rev * 100", { ppe: daPpe, rev: 8_314 }, "%", "PP&E D&A / 9M revenue");
const nvdaNetCash = companies.companies.NVDA.derived.balanceMetrics.netDebt;
const nvdaNetCashAbs = calc("closeout_nvda_net_cash_upper_bound_m", "0 - nd", { nd: nvdaNetCash }, "USD million", "net cash upper bound; omitted finance leases would reduce it");
const nvdaLeaseAdjusted = companies.companies.NVDA.derived.balanceMetrics.leaseAdjustedNetDebt;
const nvdaLeaseAdjustedAbs = calc("closeout_nvda_net_cash_incl_op_leases_upper_bound_m", "0 - nd", { nd: nvdaLeaseAdjusted }, "USD million", "net cash incl operating leases, upper bound");

const findings = [
  {
    id: "CAPEX-OVERLAP",
    severity: "medium",
    conclusion: "9M 2026 的现金 capex、非现金 PPE 增加、经营租赁 ROU、融资租赁 ROU 是同一期间的四条补充披露；没有发现跨期重叠。",
    uncertainty: `无法排除同一期间重叠：若 432 融资租赁 ROU 已包含在 11,833 非现金 PPE 增加中，总投入应为 ${totalIfFinanceLeaseOverlap.toFixed(0)}M 而不是 ${total.toFixed(0)}M。 gross PP&E 滚动无法对平（差额 ${grossPpeReconGap.toFixed(0)}M，可能是处置/转出/舍入，10-Q 未披露），因此“无重叠”只能标 UNKNOWN，不能标已证明。`,
    evidence: "10-Q cash-flow supplement; PP&E note; D01 audit"
  },
  {
    id: "CASH-VS-TOTAL-GAP",
    severity: "high",
    conclusion: `实际现金融资缺口 = 现金 capex ${investment.cashCapex} + 融资租赁本金 ${investment.financeLeasePrincipalPaid} − OCF ${investment.ocf} = ${cashGap.toFixed(0)}M；总投入缺口 ${totalGap.toFixed(0)}M 中，${nonCashGap.toFixed(0)}M 由非现金负债/租赁形成，不需要当期现金支付。`,
    uncertainty: "现金缺口未扣营运资本变化、其他融资流入与资本化利息；不是现金流预测。",
    evidence: "10-Q cash-flow statement and supplement"
  },
  {
    id: "DA-PRODUCTIVE",
    severity: "low",
    conclusion: `全部 D&A ${daTotal}M 与 PP&E 的 D&A 约 ${daPpe}M 相差不超过 ${daDifference}M（<1%）；PP&E D&A/收入约 ${daPpeToRevenue.toFixed(1)}%。`,
    uncertainty: "10-Q 的 PP&E D&A 是四舍五入到 0.1B；全部 D&A 还含软件/融资租赁 ROU 等，不能把 4,429M 精确称为“生产性资产折旧”，但差异不足以改变 D01 的结论。",
    evidence: "10-Q cash-flow statement; PP&E note"
  },
  {
    id: "NVDA-BOUNDS",
    severity: "medium",
    conclusion: `NVDA 净现金 ${nvdaNetCashAbs.toFixed(0)}M 是**上界**：报表未单独标记融资租赁负债；若存在，债务增加、净现金减少。含经营租赁的净现金 ${nvdaLeaseAdjustedAbs.toFixed(0)}M 也是上界。`,
    uncertainty: "融资租赁金额 UNKNOWN；不能把净现金当作确定值，也不能把缺失写成 0。",
    evidence: "companies.json balance.financeLease=null; financeLeaseBasis"
  },
  {
    id: "SCARCITY-SPLIT",
    severity: "high",
    conclusion: "NVIDIA 高毛利至少有两种机制：短期供给约束租金（HBM/CoWoS/系统产能）与长期技术壁垒（CUDA/生态/架构）。当前 3 家 1 期数据不能区分。",
    uncertainty: "需要毛利率在供给正常化前后的持续性、竞争对手份额、HBM/封装/系统层毛利分解；在此之前，H1 只能作为假说。",
    evidence: "H1; Agent C review"
  },
  {
    id: "IDENTITY-VS-MECHANISM",
    severity: "medium",
    conclusion: "H4（覆盖率稳定、缺口扩大）主要是融资需求恒等式；H3（RPO）是计量/口径检查；H1/H2 是经济机制假说，尚未识别因果。",
    uncertainty: "报告已按此分层；后续研究不应把恒等式或计量规则当作因果发现。",
    evidence: "hypotheses.md headings; Agent C review"
  }
];

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "PUBLIC_DOCUMENTED + DERIVED + UNKNOWN",
  calculations,
  findings,
  summary: {
    findings: findings.length,
    high: findings.filter(item => item.severity === "high").length,
    medium: findings.filter(item => item.severity === "medium").length,
    low: findings.filter(item => item.severity === "low").length,
    totalInvestmentM: total,
    totalInvestmentRangeM: [totalIfFinanceLeaseOverlap, total],
    cashGapM: cashGap,
    totalGapM: totalGap,
    nonCashGapM: nonCashGap
  }
};
await writeFile(new URL("./closeout.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify(output.summary, null, 2));
for (const item of findings) console.log(item.severity.toUpperCase(), item.id, "-", item.conclusion.slice(0, 80));
