/*
 * agent/src/workflows/data-health.js — 数据健康 / 覆盖检查工作流
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只读 build_research_panel 的覆盖/失败元数据；不重取数、不估算缺失值。
 *   2. 不把 coverage=0 当成 0 值；不判断策略好坏、不改权重。
 *   3. 不输出 PD/评级/投资结论。
 */

export const DATA_HEALTH_ID = "data-health";

export const DATA_HEALTH = Object.freeze({
  id: DATA_HEALTH_ID,
  title: "数据健康检查",
  description: "检查研究面板的覆盖、DD 覆盖、价格失败、标签与特征缺口；只读，不补数。",
  inputSchema: {
    type: "object",
    properties: {
      periods: { type: "integer", minimum: 4, maximum: 24, default: 24 }
    },
    additionalProperties: false
  }
});

async function safeExecute(tools, name, args) {
  try {
    return await tools.execute(name, args);
  } catch (error) {
    return { ok: false, code: error?.code || "TOOL_EXECUTION_ERROR", message: String(error?.message || error) };
  }
}

function pct(numerator, denominator) {
  return Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0
    ? Math.round(numerator / denominator * 1000) / 10
    : null;
}

export async function runDataHealth(input = {}, { tools } = {}) {
  if (!tools || typeof tools.execute !== "function") {
    return { ok: false, workflow: DATA_HEALTH_ID, code: "TOOLS_UNAVAILABLE", message: "deterministic tools are not configured" };
  }
  const periods = Number.isInteger(input.periods) ? input.periods : 24;
  if (periods < 4 || periods > 24) {
    return { ok: false, workflow: DATA_HEALTH_ID, code: "INVALID_INPUT", message: "periods must be an integer between 4 and 24" };
  }
  const panel = await safeExecute(tools, "build_research_panel", { periods });
  if (!panel?.ok) {
    return {
      ok: false, workflow: DATA_HEALTH_ID, code: panel?.code || "PANEL_UNAVAILABLE",
      message: `research panel failed: ${panel?.message || "unknown error"}`
    };
  }
  const stats = panel.stats || {};
  const observations = stats.observations ?? 0;
  const companies = stats.companies ?? 0;
  const ddCoverage = stats.ddCoverage ?? 0;
  const labeled = stats.labeledObservations ?? 0;
  const failures = Array.isArray(panel.failures) ? panel.failures : [];
  const marketFailures = Array.isArray(panel.marketFailures) ? panel.marketFailures : [];
  const resolved = Array.isArray(panel.resolved) ? panel.resolved : [];
  const featureCoverage = stats.featureCoverage && typeof stats.featureCoverage === "object" ? stats.featureCoverage : {};
  const ddByPeriod = stats.ddCoverageByPeriod && typeof stats.ddCoverageByPeriod === "object" ? stats.ddCoverageByPeriod : {};
  const ddReasons = stats.ddReasons && typeof stats.ddReasons === "object" ? stats.ddReasons : {};
  const weakPeriods = Object.entries(ddByPeriod)
    .map(([period, value]) => ({ period, ...value }))
    .filter(item => item.labeled > 0 && item.ddUsable < 3)
    .sort((a, b) => a.period.localeCompare(b.period));
  const sparse = Object.entries(featureCoverage)
    .map(([factor, count]) => ({ factor, count, coveragePct: pct(count, observations) }))
    .filter(item => item.count < observations)
    .sort((a, b) => (a.coveragePct ?? 0) - (b.coveragePct ?? 0) || a.factor.localeCompare(b.factor))
    .slice(0, 8);

  const lines = [
    "**数据健康检查（只读）**",
    `- 面板：${companies} 家公司 / ${observations} 观测 / ${stats.quarters ?? "n/a"} 季度；解析成功 ${resolved.length} 家`,
    `- DD 覆盖：${ddCoverage}/${observations}（${pct(ddCoverage, observations) ?? "n/a"}%）；标签覆盖：${labeled}/${observations}（${pct(labeled, observations) ?? "n/a"}%）`,
    `- 标签状态：${panel.labelStatus ?? "n/a"}`
  ];
  if (stats.creditEventPositives != null) {
    lines.push(`- 信用事件正例：严格 ${stats.creditEventPositives} / 广义 ${stats.distressEventPositives ?? 0}；有正例期数 ${stats.creditEventPeriods ?? 0}；正例标的 ${(stats.creditEventTickers || []).join("、") || "无"}`);
  }
  const reasonEntries = Object.entries(ddReasons).sort((a, b) => b[1] - a[1]);
  if (reasonEntries.length) {
    lines.push(`- DD 缺失原因：${reasonEntries.map(([reason, count]) => `${reason} ${count}`).join(" · ")}`);
  }
  if (weakPeriods.length) {
    lines.push("", "**DD 逐期不足（标签期每期至少需要 3 个可用 DD）**");
    for (const item of weakPeriods.slice(0, 8)) {
      lines.push(`- ${item.period}：DD ${item.ddUsable}/${item.observations}，有标签 ${item.labeled}，DD+标签 ${item.ddLabeled}`);
    }
    if (weakPeriods.length > 8) lines.push(`- 还有 ${weakPeriods.length - 8} 个期次未显示`);
  }
  if (sparse.length) {
    lines.push("", "**特征覆盖不足**（count/observations，不是把缺失当 0）：");
    for (const item of sparse) lines.push(`- ${item.factor}：${item.count}/${observations}（${item.coveragePct ?? "n/a"}%）`);
  } else if (observations > 0) {
    lines.push("", "特征覆盖：所有面板因子均有完整观测。");
  }
  if (failures.length) {
    lines.push("", `**公司解析失败（${failures.length}）**`);
    for (const item of failures.slice(0, 8)) {
      lines.push(`- ${item.ticker || item.query || "n/a"}：${item.code || "FAILED"}${item.message ? " — " + item.message : ""}`);
    }
  }
  if (marketFailures.length) {
    lines.push("", `**价格/市值失败（${marketFailures.length}）**`);
    for (const item of marketFailures.slice(0, 8)) {
      lines.push(`- ${item.ticker || "n/a"}：${item.code || "FAILED"}${item.message ? " — " + item.message : ""}`);
    }
  }
  if (!ddCoverage && observations) {
    lines.push("", "DD 不可用的含义：市值/波动/债务窗口不足时，Merton DD 与 Δ|IC| vs DD 都不报告；不是 0 风险。");
  } else if (ddCoverage && ddCoverage < observations) {
    lines.push("", "DD 覆盖非零不等于逐期 IC 可算：因子报告的 DD 基准还要求每期截面至少 3 个可用 DD 观测。");
  }
  lines.push("", "边界：覆盖检查只说明数据可用性，不说明策略有效；缺数不补、不插值。");
  return {
    ok: true,
    workflow: DATA_HEALTH_ID,
    status: "tool-result",
    answer: lines.join("\n"),
    steps: [{ tool: "build_research_panel", ok: true }],
    data: {
      stats,
      ddCoverageByPeriod: ddByPeriod,
      ddReasons,
      weakPeriods,
      labelStatus: panel.labelStatus ?? null,
      failures,
      marketFailures,
      resolved
    }
  };
}
