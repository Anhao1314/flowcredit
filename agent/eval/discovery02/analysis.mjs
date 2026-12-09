/*
 * agent/eval/discovery02/analysis.mjs — 跨公司派生指标（只做算术，不做解释）
 *
 * 不做什么（硬约束）：
 *   1. 只读 companies.json / scenarios.json；不联网、不调用模型。
 *   2. 不把派生比率写成因果结论；输出只含公式、输入、值。
 *   3. 不修改原始 facts；本文件只追加 analysis.json。
 */
import { readFile, writeFile } from "node:fs/promises";
import { evaluateExpression } from "../../src/calculation.js";

const companies = JSON.parse(await readFile(new URL("./companies.json", import.meta.url), "utf8"));
const scenarios = JSON.parse(await readFile(new URL("./scenarios.json", import.meta.url), "utf8"));
const q = companies.qualitative;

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

const nvdaDcGrowth = calc("nvda_data_center_growth_pct", "(dc / prior - 1) * 100", { dc: q.NVDA.dataCenterRevenueUsdM, prior: q.NVDA.dataCenterPriorUsdM }, "%", "latest quarter YoY");
const nvdaHyperGrowth = calc("nvda_hyperscale_growth_pct", "(v / prior - 1) * 100", { v: q.NVDA.hyperscaleRevenueUsdM, prior: q.NVDA.hyperscalePriorUsdM }, "%", "latest quarter YoY");
const nvdaAiCloudGrowth = calc("nvda_ai_cloud_growth_pct", "(v / prior - 1) * 100", { v: q.NVDA.aiCloudsIndustrialEnterpriseUsdM, prior: q.NVDA.aiCloudsPriorUsdM }, "%", "latest quarter YoY");
const nvdaHyperShare = calc("nvda_hyperscale_share_of_dc_pct", "v / dc * 100", { v: q.NVDA.hyperscaleRevenueUsdM, dc: q.NVDA.dataCenterRevenueUsdM }, "%", "share of Data Center revenue");
const nvdaAiCloudShare = calc("nvda_ai_cloud_share_of_dc_pct", "v / dc * 100", { v: q.NVDA.aiCloudsIndustrialEnterpriseUsdM, dc: q.NVDA.dataCenterRevenueUsdM }, "%", "share of Data Center revenue");

const msftSegmentShare = calc("msft_agents_infra_share_pct", "seg / total * 100", { seg: q.MSFT.agentsAndInfraRevenueUsdM, total: 92_279 }, "%", "segment revenue / total revenue, Q1 FY2027");
const msftSegmentGross = calc("msft_agents_infra_gross_margin_pct", "(seg - cost) / seg * 100", { seg: q.MSFT.agentsAndInfraRevenueUsdM, cost: q.MSFT.agentsAndInfraCostUsdM }, "%", "segment gross margin");
const msftSegmentOp = calc("msft_agents_infra_op_margin_pct", "op / seg * 100", { op: q.MSFT.agentsAndInfraOperatingIncomeUsdM, seg: q.MSFT.agentsAndInfraRevenueUsdM }, "%", "segment operating margin");
const msftCloudShare = calc("msft_cloud_share_pct", "cloud / total * 100", { cloud: q.MSFT.microsoftCloudRevenueUsdM, total: 92_279 }, "%", "Microsoft Cloud / total revenue");
const msftCommercialRpoWithin12m = calc("msft_commercial_rpo_within_12m_m", "rpo * 0.30", { rpo: q.MSFT.commercialRpoUsdM }, "USD million", "30% of commercial RPO; 30% applies to both total and commercial RPO per 10-Q");

const crwvInvestmentRevenue = calc("crwv_total_investment_to_revenue_x", "inv / rev", { inv: 46_688, rev: 8_314 }, "x", "9M 2026 total capacity investment / 9M revenue");

const cross = {
  crwv: {
    ttmRevenue: companies.companies.CRWV.derived.ttm.revenue,
    grossMarginPct: companies.companies.CRWV.derived.ttm.grossMarginPct,
    opMarginPct: companies.companies.CRWV.derived.ttm.opMarginPct,
    capexIntensityPct: companies.companies.CRWV.derived.ttm.capexIntensityPct,
    fcfMarginPct: companies.companies.CRWV.derived.ttm.fcfMarginPct,
    leaseAdjustedNetDebtM: companies.companies.CRWV.derived.balanceMetrics.leaseAdjustedNetDebt,
    leaseAdjustedNetDebtToEquityX: companies.companies.CRWV.derived.balanceMetrics.leaseAdjustedNetDebtToEquity,
    rpoToRevenueX: companies.companies.CRWV.derived.balanceMetrics.rpoToRevenue
  },
  nvda: {
    ttmRevenue: companies.companies.NVDA.derived.ttm.revenue,
    grossMarginPct: companies.companies.NVDA.derived.ttm.grossMarginPct,
    opMarginPct: companies.companies.NVDA.derived.ttm.opMarginPct,
    capexIntensityPct: companies.companies.NVDA.derived.ttm.capexIntensityPct,
    fcfMarginPct: companies.companies.NVDA.derived.ttm.fcfMarginPct,
    netDebtM: companies.companies.NVDA.derived.balanceMetrics.netDebt,
    leaseAdjustedNetDebtToEquityX: companies.companies.NVDA.derived.balanceMetrics.leaseAdjustedNetDebtToEquity,
    rpoToRevenueX: companies.companies.NVDA.derived.balanceMetrics.rpoToRevenue
  },
  msft: {
    ttmRevenue: companies.companies.MSFT.derived.ttm.revenue,
    grossMarginPct: companies.companies.MSFT.derived.ttm.grossMarginPct,
    opMarginPct: companies.companies.MSFT.derived.ttm.opMarginPct,
    capexIntensityPct: companies.companies.MSFT.derived.ttm.capexIntensityPct,
    fcfMarginPct: companies.companies.MSFT.derived.ttm.fcfMarginPct,
    netDebtM: companies.companies.MSFT.derived.balanceMetrics.netDebt,
    leaseAdjustedNetDebtToEquityX: companies.companies.MSFT.derived.balanceMetrics.leaseAdjustedNetDebtToEquity,
    rpoToRevenueX: companies.companies.MSFT.derived.balanceMetrics.rpoToRevenue
  }
};

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "DERIVED",
  nvdaSegments: { dataCenterGrowthPct: nvdaDcGrowth, hyperscaleGrowthPct: nvdaHyperGrowth, aiCloudGrowthPct: nvdaAiCloudGrowth, hyperscaleSharePct: nvdaHyperShare, aiCloudSharePct: nvdaAiCloudShare },
  msftSegments: { agentsInfraSharePct: msftSegmentShare, agentsInfraGrossMarginPct: msftSegmentGross, agentsInfraOpMarginPct: msftSegmentOp, cloudSharePct: msftCloudShare, commercialRpoWithin12mM: msftCommercialRpoWithin12m },
  crwv: { totalInvestmentToRevenueX: crwvInvestmentRevenue },
  cross,
  scenarios: {
    breakEvenLifeYears: scenarios.crwvSteadyState.breakEvenLife,
    baseFcfAt6Years: scenarios.crwvSteadyState.baseScenarios[0].fcf,
    baseFcfAt12Years: scenarios.crwvSteadyState.baseScenarios[3].fcf,
    breakEvenAt50PctUplift: scenarios.crwvSteadyState.revenueUpliftSameAssetBase[2].breakEven,
    breakEvenAfter100bp: scenarios.crwvSteadyState.rateShock.breakEvenAfterShock,
    rpoStress10PctLostM: scenarios.rpoStress.scenarios[0].lost,
    rpoStress25PctLostM: scenarios.rpoStress.scenarios[1].lost
  },
  calculations
};
await writeFile(new URL("./analysis.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify(output, null, 2));
