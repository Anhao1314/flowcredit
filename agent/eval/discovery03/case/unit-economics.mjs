/*
 * agent/eval/discovery03/case/unit-economics.mjs — 第一份 AI 原生单位经济案例
 *
 * 研究问题：在公开 API 报价与公开 GPU 租金下，$0.60/1M 输出 token
 * 需要多少聚合吞吐/利用率才能覆盖 H100 GPU 小时成本？
 *
 * 不做什么（硬约束）：
 *   1. 不把公开报价当成交价或成本；不把 benchmark 当生产利用率。
 *   2. 不假设 DeepSeek flash 一定跑在单张 H100 上；模型/硬件映射标 UNKNOWN。
 *   3. 不把 GPU 成本当成完整推理成本；电力、网络、CPU、存储、空闲、重试、SLA 未计。
 *   4. 不输出定价建议或投资结论；只做条件计算与敏感性。
 */
import { writeFile } from "node:fs/promises";
import { evaluateExpression } from "../../../src/calculation.js";

const accessed = "2026-12-09";
const sources = {
  api: {
    provider: "DeepSeek",
    model: "deepseek-flash",
    url: "https://api-docs.deepseek.com/quick_start/pricing",
    observed: { outputOffPeakUsdPer1M: 0.60, outputPeakUsdPer1M: 1.20, inputCacheMissOffPeakUsdPer1M: 0.15 },
    evidence: "PUBLIC_QUOTED (P-LIST)",
    note: "Off-peak output price; peak is exactly 2x. Price is a list price, not a transaction price or provider cost."
  },
  gpu: [
    { provider: "RunPod", product: "H100 SXM (Secure Cloud)", url: "https://www.runpod.io/pricing", usdPerGpuHour: 4.39, evidence: "PUBLIC_QUOTED (P-LIST)" },
    { provider: "CoreWeave", product: "8x H100 spot", url: "https://www.coreweave.com/pricing", usdPerGpuHour: 22.24 / 8, evidence: "PUBLIC_QUOTED (P-TXN approximate)" },
    { provider: "CoreWeave", product: "8x H100 on-demand", url: "https://www.coreweave.com/pricing", usdPerGpuHour: 64.56 / 8, evidence: "PUBLIC_QUOTED (P-LIST)" }
  ],
  benchmark: {
    nvidiaTpsPerUser: 66,
    nvidiaClaimUsdPer1M: 0.09,
    nvidiaUrl: "https://www.nvidia.com/en-us/data-center/h100/",
    evidence: "PUBLIC_QUOTED (vendor TCO claim, not third-party benchmark)",
    note: "66 TPS/user is a vendor TPS-per-user claim for GPT-OSS-120B on vLLM; not a benchmark for deepseek-flash."
  }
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

const pricePerMillion = sources.api.observed.outputOffPeakUsdPer1M;
const pricePerToken = calc("price_per_token_usd", "p / 1000000", { p: pricePerMillion }, "USD/token", "off-peak output list price");
const taskTokens = 3000;
const benchmarkTps = 3000;
const utilizationScenarios = [0.5, 1.0];
const benchmarkScenarios = [1000, 2000, 3000, 4000];

const rows = [];
for (const gpu of sources.gpu) {
  const costPerSecond = calc(`gpu_cost_per_second_${gpu.provider}_${gpu.product.replace(/\W+/g, "_")}`, "usd / 3600", { usd: gpu.usdPerGpuHour }, "USD/GPU-second", `${gpu.provider} ${gpu.product}`);
  const breakEvenTps = calc(`break_even_tps_${gpu.provider}_${gpu.product.replace(/\W+/g, "_")}`, "cps / ppt", { cps: costPerSecond, ppt: pricePerToken }, "tokens/second", "aggregate output throughput needed to cover GPU cost at the list price");
  const nvidiaUsers = calc(`break_even_concurrent_users_${gpu.provider}_${gpu.product.replace(/\W+/g, "_")}`, "tps / tpsuser", { tps: breakEvenTps, tpsuser: sources.benchmark.nvidiaTpsPerUser }, "concurrent users", "cross-check against NVIDIA 66 TPS/user claim; model mapping UNKNOWN");
  const utilizationRows = utilizationScenarios.map(utilization => {
    const costPerMillion = calc(`cost_per_million_${gpu.provider}_${gpu.product.replace(/\W+/g, "_")}_u${Math.round(utilization * 100)}`, "cps / (tps * u) * 1000000", { cps: costPerSecond, tps: benchmarkTps, u: utilization }, "USD/1M tokens", `GPU cost at ${Math.round(utilization * 100)}% utilization, ${benchmarkTps} tok/s benchmark`);
    const margin = calc(`margin_${gpu.provider}_${gpu.product.replace(/\W+/g, "_")}_u${Math.round(utilization * 100)}`, "(p - c) / p * 100", { p: pricePerMillion, c: costPerMillion }, "%", "gross margin on GPU cost only; excludes other costs");
    const perTask = calc(`cost_per_task_${gpu.provider}_${gpu.product.replace(/\W+/g, "_")}_u${Math.round(utilization * 100)}`, "cpm * task / 1000000", { cpm: costPerMillion, task: taskTokens }, "USD/task", `GPU cost per ${taskTokens}-token task`);
    return { utilization, costPerMillion, marginPct: margin, costPerTask: perTask };
  });
  const requiredUtilizationAtBenchmark = calc(`required_utilization_${gpu.provider}_${gpu.product.replace(/\W+/g, "_")}`, "tps / bench * 100", { tps: breakEvenTps, bench: benchmarkTps }, "%", `required utilization at ${benchmarkTps} tok/s benchmark`);
  rows.push({ ...gpu, costPerSecond, breakEvenTps, nvidiaUsers, requiredUtilizationAtBenchmark, utilizationRows });
}

const nvidiaPriceToken = calc("nvidia_claim_price_per_token", "p / 1000000", { p: sources.benchmark.nvidiaClaimUsdPer1M }, "USD/token", "NVIDIA vendor TCO claim $0.09/1M");
const nvidiaImpliedTps = calc("nvidia_implied_tps", "cps / ppt", { cps: 4.39 / 3600, ppt: nvidiaPriceToken }, "tokens/second", "RunPod $4.39/hr / NVIDIA $0.09/1M; cross-check only");
const nvidiaImpliedUsers = calc("nvidia_implied_users", "tps / tpsuser", { tps: nvidiaImpliedTps, tpsuser: sources.benchmark.nvidiaTpsPerUser }, "concurrent users", "implied users at 66 TPS/user");

const benchmarkSensitivity = benchmarkScenarios.map(bench => ({
  benchmarkTps: bench,
  rows: rows.map(row => ({
    provider: row.provider,
    product: row.product,
    requiredUtilizationPct: calc(`req_util_${row.provider}_${row.product.replace(/\W+/g, "_")}_b${bench}`, "tps / bench * 100", { tps: row.breakEvenTps, bench }, "%", `required utilization at ${bench} tok/s`)
  }))
}));

const output = {
  generatedAt: new Date().toISOString(),
  accessed,
  evidence: "PUBLIC_QUOTED + DERIVED + SCENARIO + UNKNOWN",
  question: "在公开 API 报价与公开 GPU 租金下，$0.60/1M 输出 token 需要多少聚合吞吐/利用率才能覆盖 H100 GPU 小时成本？",
  sources,
  inputs: { pricePerMillion, pricePerToken, taskTokens, benchmarkTps, utilizationScenarios },
  rows,
  nvidiaCrossCheck: { pricePerMillion: sources.benchmark.nvidiaClaimUsdPer1M, impliedTps: nvidiaImpliedTps, impliedUsers: nvidiaImpliedUsers },
  benchmarkSensitivity,
  calculations,
  unknowns: [
    "DeepSeek flash 的实际硬件/模型映射未知；不能假设它跑在单张 H100 上。",
    "公开 API 价格不是供应商推理成本；GPU 租金不是企业采购成本。",
    "3,000 tok/s 是情景假设，不是 deepseek-flash 的实测吞吐；需 MLPerf/厂商 benchmark 复核。",
    "GPU 成本不含电力、网络、CPU、存储、空闲、失败重试、SLA 冗余与毛利。",
    "实际利用率未知；本报告只计算‘要达到多少利用率’。",
    "输入 token 未计入；若任务输入/输出比高，需另算 blended price。"
  ],
  counterexamples: [
    "若真实吞吐只有 1,000 tok/s，CoreWeave on-demand 即使 100% 利用率也无法覆盖 $0.60/1M。",
    "若真实吞吐 4,000 tok/s，RunPod 在 50.8% 利用率即可覆盖；同样的 API 价格在更高吞吐硬件上成立。",
    "若 GPU 采购是 CoreWeave spot（$2.78/hr），所需利用率显著低于 on-demand（$8.07/hr）。"
  ]
};
await writeFile(new URL("./unit-economics.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify({
  rows: rows.map(row => ({ provider: row.provider, product: row.product, usdPerGpuHour: row.usdPerGpuHour, breakEvenTps: Number(row.breakEvenTps.toFixed(1)), requiredUtilizationPct: Number(row.requiredUtilizationAtBenchmark.toFixed(1)), nvidiaUsers: Number(row.nvidiaUsers.toFixed(1)), utilization: row.utilizationRows.map(u => ({ u: u.utilization, cost: Number(u.costPerMillion.toFixed(3)), margin: Number(u.marginPct.toFixed(1)) })) })),
  benchmarkSensitivity,
  nvidiaCrossCheck: { impliedTps: Number(nvidiaImpliedTps.toFixed(1)), impliedUsers: Number(nvidiaImpliedUsers.toFixed(1)) }
}, null, 2));
