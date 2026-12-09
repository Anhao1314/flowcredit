/*
 * agent/eval/discovery02/scenarios.mjs — 可复算情景与价值捕获分解
 *
 * 不做什么（硬约束）：
 *   1. 情景不是预测；所有非披露输入标 ASSUMPTION，并给出敏感性区间。
 *   2. 不编造 GPU 利用率、token 价格、合同毛利、WACC；只用已披露会计数和明确假设。
 *   3. 不把“维持性 Capex = PP&E / 寿命”当成事实；它是稳态替代成本代理。
 *   4. 不输出估值、目标价或信用结论。
 */
import { readFile, writeFile } from "node:fs/promises";
import { evaluateExpression } from "../../src/calculation.js";

const companies = JSON.parse(await readFile(new URL("./companies.json", import.meta.url), "utf8"));
const crwv = companies.companies.CRWV;
const nvda = companies.companies.NVDA;
const msft = companies.companies.MSFT;
const q = crwv.derived.quarter;
const ttm = crwv.derived.ttm;

const calculations = [];
function calc(id, formula, inputs, unit, note, evidence = "SCENARIO") {
  const substituted = formula.replace(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g, key => {
    if (!Object.hasOwn(inputs, key)) throw new Error(`missing input ${key} for ${id}`);
    return String(inputs[key]);
  });
  const result = evaluateExpression(substituted);
  calculations.push({ id, formula, inputs, value: result.value, unit, note, evidence });
  return result.value;
}

// ---- CoreWeave steady-state unit economics ----
// Revenue, operating income and interest are annualized from the latest quarter.
// Cash opex = revenue - operating income - D&A (D&A annualized from 9M cash-flow D&A).
const rev = calc("crwv_run_rate_revenue_m", "q3 * 4", { q3: 3_661 }, "USD million/year", "Q3 2026 x 4");
const op = calc("crwv_run_rate_operating_income_m", "q3 * 4", { q3: 207 }, "USD million/year", "Q3 2026 x 4");
const da = calc("crwv_run_rate_da_m", "da9m * 4 / 3", { da9m: 4_429 }, "USD million/year", "9M 2026 D&A x 4/3");
const cashOpex = calc("crwv_run_rate_cash_opex_m", "rev - op - da", { rev, op, da }, "USD million/year", "revenue - operating income - D&A; includes operating lease cost");
const interest = calc("crwv_run_rate_interest_m", "q3 * 4", { q3: 769 }, "USD million/year", "Q3 2026 interest expense on debt x 4; 9M x 4/3 would be 2,696 (14% lower) because debt rose in Q3");
const ppe = calc("crwv_net_ppe_m", "ppe", { ppe: crwv.balance.ppeNet.val / 1e6 }, "USD million", "2026-09-30 net PP&E");
const cip = calc("crwv_construction_in_progress_m", "cip", { cip: 9_339 }, "USD million", "construction in progress, not yet producing revenue");
const productivePpe = calc("crwv_productive_net_ppe_m", "ppe - cip", { ppe, cip }, "USD million", "net PP&E excluding CIP; used for maintenance capex");
const cashAfterInterest = calc("crwv_cash_after_interest_before_capex_m", "rev - opex - interest", { rev, opex: cashOpex, interest }, "USD million/year", "cash after cash opex and interest, before maintenance/replacement capex");

const lives = [6, 8, 10, 12];
const baseScenarios = lives.map(life => {
  const maintenance = calc(`crwv_maintenance_capex_life_${life}_m`, "ppe / life", { ppe: productivePpe, life }, "USD million/year", `productive PP&E / ${life} years (ASSUMPTION)`);
  const fcf = calc(`crwv_steady_state_fcf_life_${life}_m`, "contrib - maint", { contrib: cashAfterInterest, maint: maintenance }, "USD million/year", `steady-state FCF at ${life}-year replacement life`);
  const margin = calc(`crwv_steady_state_fcf_margin_life_${life}_pct`, "fcf / rev * 100", { fcf, rev }, "%", `FCF margin at ${life}-year life`);
  return { life, maintenance, fcf, margin };
});
const breakEvenLife = calc(
  "crwv_break_even_replacement_life_years",
  "ppe / contrib",
  { ppe: productivePpe, contrib: cashAfterInterest },
  "years",
  "replacement life at which steady-state FCF = 0, current run-rate, productive PP&E"
);
const breakEvenLifeIncludingCip = calc(
  "crwv_break_even_replacement_life_including_cip_years",
  "ppe / contrib",
  { ppe, contrib: cashAfterInterest },
  "years",
  "upper-bound version using total net PP&E including CIP"
);
const includingCipScenarios = lives.map(life => {
  const maintenance = calc(`crwv_maintenance_capex_including_cip_life_${life}_m`, "ppe / life", { ppe, life }, "USD million/year", `total net PP&E including CIP / ${life} years (upper bound)`);
  const fcf = calc(`crwv_steady_state_fcf_including_cip_life_${life}_m`, "contrib - maint", { contrib: cashAfterInterest, maint: maintenance }, "USD million/year", `steady-state FCF including CIP at ${life}-year life`);
  return { life, maintenance, fcf, margin: fcf / rev * 100 };
});

// Revenue uplift scenario: incremental revenue carries a 60% contribution margin.
// This is an ASSUMPTION, not a disclosed contract margin.
const upliftScenarios = [0, 25, 50].map(upliftPct => {
  const incremental = calc(`crwv_incremental_revenue_${upliftPct}_m`, "rev * pct / 100", { rev, pct: upliftPct }, "USD million/year", `revenue +${upliftPct}%`);
  const incrementalContrib = calc(`crwv_incremental_contribution_${upliftPct}_m`, "inc * 0.60", { inc: incremental }, "USD million/year", "60% incremental contribution (ASSUMPTION)");
  const available = calc(`crwv_available_for_capex_${upliftPct}_m`, "contrib + inc_contrib", { contrib: cashAfterInterest, inc_contrib: incrementalContrib }, "USD million/year", "cash available for replacement capex");
  const rows = lives.map(life => {
    const maintenance = productivePpe / life;
    const fcf = available - maintenance;
    return { life, maintenance, fcf, margin: fcf / (rev + incremental) * 100 };
  });
  const breakEven = calc(`crwv_break_even_life_uplift_${upliftPct}_years`, "ppe / avail", { ppe: productivePpe, avail: available }, "years", `break-even replacement life at +${upliftPct}% revenue, same asset base`);
  return { upliftPct, incremental, incrementalContrib, available, breakEven, rows };
});

// Interest-rate sensitivity: +100bp on financial debt + finance lease.
const debtBase = crwv.derived.balanceMetrics.financialDebt + crwv.derived.balanceMetrics.financeLease;
const rateShock = calc("crwv_interest_rate_shock_100bp_m", "debt * 0.01", { debt: debtBase }, "USD million/year", "+100bp on financial debt + finance lease; ASSUMPTION that all reprices (finance leases may be fixed)");
const contributionAfterShock = calc("crwv_contribution_after_100bp_m", "contrib - shock", { contrib: cashAfterInterest, shock: rateShock }, "USD million/year", "same revenue/capex, higher interest");
const breakEvenAfterShock = calc("crwv_break_even_life_after_100bp_years", "ppe / contrib", { ppe: productivePpe, contrib: contributionAfterShock }, "years", "break-even replacement life after +100bp, productive PP&E");

// ---- Value-capture ladder: per $100 of revenue ----
function per100(prefix, revenue, lines) {
  return Object.fromEntries(Object.entries(lines).map(([key, value]) => [
    key,
    calc(`${prefix}_${key}_per_100`, "value / rev * 100", { value, rev: revenue }, "USD per $100 revenue", `${key} per $100 revenue`)
  ]));
}
const crwvLadder = per100("crwv", 3_661, {
  grossProfit: 3_661 - 1_183,
  da: 1_900,
  operatingIncome: 207,
  interest: 769,
  netIncome: -709
});
const nvdaLadder = per100("nvda", 96_221, {
  grossProfit: 96_221 - 24_079,
  operatingIncome: 63_734,
  netIncome: 59_688
});
const msftSegmentLadder = per100("msft_agents_infra", 76_795, {
  grossProfit: 76_795 - 23_887,
  opex: 12_350,
  operatingIncome: 40_558
});

// ---- RPO stress test ----
const rpoNear = calc("crwv_rpo_near_24m_m", "rpo * 0.36", { rpo: crwv.balance.rpo.val / 1e6 }, "USD million", "36% of RPO within 24 months");
const rpoStress = [0.10, 0.25].map(pct => {
  const lost = calc(`crwv_rpo_stress_lost_${Math.round(pct * 100)}_m`, "near * pct", { near: rpoNear, pct }, "USD million", `${Math.round(pct * 100)}% of near-24m RPO not recognized; cumulative 24-month loss`);
  const share = calc(`crwv_rpo_stress_lost_${Math.round(pct * 100)}_to_revenue_pct`, "lost / rev * 100", { lost, rev }, "%", "lost revenue as % of current annual run-rate");
  return { pct, lost, share };
});

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "PUBLIC_DOCUMENTED + DERIVED + SCENARIO",
  inputs: {
    crwv: { revenueRunRate: rev, operatingIncomeRunRate: op, daRunRate: da, cashOpexRunRate: cashOpex, interestRunRate: interest, netPpe: ppe, cip, productiveNetPpe: productivePpe, cashAfterInterestBeforeCapex: cashAfterInterest, financialDebt: debtBase },
    assumptions: [
      "Revenue, operating income and interest are Q3 2026 x 4; D&A is 9M 2026 x 4/3. These are run-rates, not forecasts.",
      "Maintenance capex = productive net PP&E (net PP&E minus CIP) / replacement life. The version using total net PP&E including CIP is shown as an upper bound. Replacement cost is assumed equal to book value.",
      "Incremental revenue carries 60% contribution margin. This is an assumption; CoreWeave has not disclosed contract-level margin.",
      "No price decline, no utilization change, no growth capex, no working-capital change, no taxes.",
      "Interest +100bp applies to financial debt + finance lease only; operating lease payments are inside cash opex."
    ]
  },
  crwvSteadyState: { productivePpe, cip, baseScenarios, baseScenariosIncludingCip: includingCipScenarios, breakEvenLife, breakEvenLifeIncludingCip, revenueUpliftSameAssetBase: upliftScenarios, rateShock: { rateShock, contributionAfterShock, breakEvenAfterShock } },
  valueCapturePer100: { crwv: crwvLadder, nvda: nvdaLadder, msftAgentsAndInfra: msftSegmentLadder },
  valueCaptureScope: {
    CRWV: { scope: "company", period: "2026-07-01..2026-09-30" },
    NVDA: { scope: "company (includes Edge; not Data Center only)", period: "2026-04-27..2026-07-26" },
    MSFT: { scope: "segment Agents and Infra (83.2% of company revenue)", period: "2026-07-01..2026-09-30" },
    note: "Not a like-for-like comparison: two company-level rows and one segment row, two periods. Use only to explain accounting layers, not to rank."
  },
  rpoStress: { near24m: rpoNear, scenarios: rpoStress },
  calculations,
  limitations: [
    "The scenario is a sensitivity tool, not a valuation. A 6-year life is CoreWeave's disclosed accounting life for technology equipment; actual GPU economic life may differ.",
    "The base case excludes 9,339M construction in progress from the maintenance base; including CIP raises the break-even life to the upper-bound value reported.",
    "Revenue uplift scenarios hold the asset base constant; they represent higher utilization/price/mix, not volume growth from new capex. A volume-growth case would require additional assets and capex.",
    "Cash opex includes operating lease cost (1,592M 9M 2026), so leased capacity is not in the PP&E denominator; the break-even life applies to owned assets only.",
    "Microsoft Agents and Infra is not an AI-only segment; the Microsoft row is a segment (83.2% of company revenue), while the NVIDIA and CoreWeave rows are company-level. NVIDIA's row includes Edge; it is not Data Center only."
  ]
};
await writeFile(new URL("./scenarios.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({
  breakEvenLife: Number(breakEvenLife.toFixed(2)),
  base: baseScenarios.map(row => ({ life: row.life, fcf: Math.round(row.fcf), margin: Number(row.margin.toFixed(1)) })),
  uplift: upliftScenarios.map(row => ({ upliftPct: row.upliftPct, breakEven: Number(row.breakEven.toFixed(2)), fcfAt6: Math.round(row.rows[0].fcf) })),
  rateShock: { breakEvenAfterShock: Number(breakEvenAfterShock.toFixed(2)) },
  rpoStress: rpoStress.map(row => ({ pct: row.pct, lost: Math.round(row.lost), share: Number(row.share.toFixed(1)) }))
}, null, 2));
