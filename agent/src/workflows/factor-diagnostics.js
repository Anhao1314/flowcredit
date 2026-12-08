/*
 * agent/src/workflows/factor-diagnostics.js — 因子诊断（只读研究层）
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只读 factor_report 已经算好的 IC / 多重检验结果；不重算、不拟合、不选因子。
 *   2. 不做显著性声明：只转录 significantAdjusted；样本小、标签是市场代理时必须明说。
 *   3. 不把公开面板缺失的经营分量补成 0 或估算值——列出不可算项与所需数据。
 *   4. 不改引擎权重、不写 TAI/CCI/grade/decision。
 */

const finite = value => typeof value === "number" && Number.isFinite(value);
const round3 = value => finite(value) ? Math.round(value * 1000) / 1000 : null;

/**
 * 引擎的五个信用分量在公开面板中的可算性。
 * 公开 SEC 面板只有财务/资本结构字段；Token/GPU/回款/客户字段来自经营 intake。
 */
export const ENGINE_COMPONENT_REQUIREMENTS = Object.freeze([
  { component: "tokenActivity", label: "Token 活跃度（TAI）", fields: ["inputTokensM", "outputTokensM", "validRatePct"], available: false },
  { component: "repayment", label: "偿付表现", fields: ["repaymentRatePct", "overdue30Pct"], available: false },
  { component: "customer", label: "客户结构", fields: ["payingCustomers", "top5ConcentrationPct", "customerHHI"], available: false },
  { component: "economics", label: "经营经济性", fields: ["computeSpendUsd", "gpuHours"], available: false },
  { component: "continuity", label: "经营连续性", fields: ["operatingHistoryDays", "dataCoveragePct"], available: false }
]);

/**
 * 把 factor_report 的 IC 汇总与多重检验结果整理成诊断行。
 * incrementalAbsIcVsDd：|meanIc| − |DD meanIc|；正数表示该因子在这批样本上
 * 比 Merton DD 基准有更多截面区分度，但这仍是同一批样本的探索性比较，不是增量检验。
 */
export function buildFactorDiagnostics(report = {}, { panelStats = null } = {}) {
  const summary = Array.isArray(report.icSummary) ? report.icSummary : [];
  const benchmark = report.benchmark && typeof report.benchmark === "object" ? report.benchmark : null;
  const adjusted = new Map();
  for (const row of report.multipleTesting?.factors ?? []) {
    if (row && typeof row.factor === "string") adjusted.set(row.factor, row);
  }
  const ddAbs = benchmark && finite(benchmark.meanIc) ? Math.abs(benchmark.meanIc) : null;
  const rows = summary
    .filter(row => row && typeof row.factor === "string")
    .map(row => {
      const stats = adjusted.get(row.factor) ?? null;
      return {
        factor: row.factor,
        periods: row.periods ?? 0,
        meanIc: row.meanIc ?? null,
        icir: row.icir ?? null,
        tStat: row.tStat ?? null,
        pRaw: stats?.pRaw ?? null,
        pAdjusted: stats?.pAdjusted ?? null,
        significantRaw: stats?.significantRaw ?? null,
        significantAdjusted: stats?.significantAdjusted ?? null,
        incrementalAbsIcVsDd: finite(row.meanIc) && ddAbs !== null ? round3(Math.abs(row.meanIc) - ddAbs) : null
      };
    })
    .sort((a, b) => {
      const aKey = Math.abs(a.meanIc ?? 0);
      const bKey = Math.abs(b.meanIc ?? 0);
      return bKey - aKey || String(a.factor).localeCompare(String(b.factor));
    });

  const notComputable = ENGINE_COMPONENT_REQUIREMENTS.filter(item => !item.available)
    .map(item => ({ ...item, reason: "公开 SEC 面板不含 Token/GPU/回款/客户字段；需要经营 intake 数据" }));
  const ddCoverage = panelStats?.ddCoverage ?? null;
  const ddObservations = panelStats?.observations ?? null;
  const ddByPeriod = panelStats?.ddCoverageByPeriod && typeof panelStats.ddCoverageByPeriod === "object" ? panelStats.ddCoverageByPeriod : {};
  const ddWeakPeriods = Object.entries(ddByPeriod)
    .map(([period, value]) => ({ period, ...value }))
    .filter(item => item.labeled > 0 && item.ddUsable < 3)
    .sort((a, b) => a.period.localeCompare(b.period))
    .slice(0, 6);
  const ddReasons = panelStats?.ddReasons && typeof panelStats.ddReasons === "object" ? panelStats.ddReasons : null;

  const proxyReport = report.proxyCompanion && typeof report.proxyCompanion === "object" ? report.proxyCompanion : null;
  let proxyCompanion = null;
  if (proxyReport && Array.isArray(proxyReport.icSummary)) {
    const proxyBenchmark = proxyReport.benchmark && typeof proxyReport.benchmark === "object" ? proxyReport.benchmark : null;
    const proxyAdjusted = new Map();
    for (const row of proxyReport.multipleTesting?.factors ?? []) {
      if (row && typeof row.factor === "string") proxyAdjusted.set(row.factor, row);
    }
    const proxyDdAbs = proxyBenchmark && finite(proxyBenchmark.meanIc) ? Math.abs(proxyBenchmark.meanIc) : null;
    const proxyRows = proxyReport.icSummary
      .filter(row => row && typeof row.factor === "string")
      .map(row => {
        const stats = proxyAdjusted.get(row.factor) ?? null;
        return {
          factor: row.factor,
          periods: row.periods ?? 0,
          meanIc: row.meanIc ?? null,
          tStat: row.tStat ?? null,
          significantAdjusted: stats?.significantAdjusted ?? null,
          incrementalAbsIcVsDd: finite(row.meanIc) && proxyDdAbs !== null ? round3(Math.abs(row.meanIc) - proxyDdAbs) : null
        };
      })
      .sort((a, b) => Math.abs(b.meanIc ?? 0) - Math.abs(a.meanIc ?? 0) || a.factor.localeCompare(b.factor));
    proxyCompanion = {
      labelStatus: proxyReport.labelStatus ?? null,
      labels: proxyReport.labels ?? null,
      benchmark: proxyBenchmark ? { factor: "dd", periods: proxyBenchmark.periods ?? 0, meanIc: proxyBenchmark.meanIc ?? null, icir: proxyBenchmark.icir ?? null, tStat: proxyBenchmark.tStat ?? null } : null,
      rows: proxyRows,
      adjustedSignificant: proxyRows.filter(row => row.significantAdjusted === true).map(row => row.factor)
    };
  }

  return {
    version: "flowcredit.factor_diagnostics/v0.2",
    labelStatus: report.labelStatus ?? null,
    labels: report.labels ?? null,
    ddCoverage,
    ddObservations,
    ddWeakPeriods,
    ddReasons,
    benchmark: benchmark ? { factor: "dd", periods: benchmark.periods ?? 0, meanIc: benchmark.meanIc ?? null, icir: benchmark.icir ?? null, tStat: benchmark.tStat ?? null } : null,
    multipleTesting: report.multipleTesting?.method ?? null,
    adjustedSignificant: rows.filter(row => row.significantAdjusted === true).map(row => row.factor),
    rawSignificant: rows.filter(row => row.significantRaw === true).map(row => row.factor),
    rows,
    proxyCompanion,
    notComputable,
    caveats: [
      "因子 IC 是逐期截面 Rank IC，属探索性统计；样本小。",
      "只有 significantAdjusted=true 才过多重检验校正；raw 显著不算证据。",
      "DD 是结构基准；incrementalAbsIcVsDd 是同一批样本的绝对 IC 差，不是增量检验。",
      "标签非 credit-events-file 时是市场代理，不是信用事件。",
      "proxyCompanion 使用市场代理标签，仅用于让 DD 基准可算；不是主证据，不能与主标签 IC 混用。",
      "TAI/CCI 的 Token/回款/客户/算力/连续性分量无法从公开面板计算。"
    ]
  };
}

/** 诊断 → 回答段落（纯文本，供工作流拼接）。 */
export function renderFactorDiagnostics(diagnostics, { maxRows = 6 } = {}) {
  const lines = ["**因子诊断（对照 DD 基准）**"];
  const benchmark = diagnostics.benchmark;
  if (benchmark && finite(benchmark.meanIc)) {
    lines.push(`- DD 基准：meanIC ${benchmark.meanIc}（${benchmark.periods} 期）`);
  } else {
    lines.push("- DD 基准：不可用（逐期截面可用 DD 观测不足 3 个，或 t 统计无法计算；覆盖不等于逐期可算，Δ|IC| vs DD 因此不报告）");
  }
  if (diagnostics.ddCoverage != null) {
    const pct = diagnostics.ddObservations ? Math.round(diagnostics.ddCoverage / diagnostics.ddObservations * 1000) / 10 : null;
    lines.push(`- DD 覆盖：${diagnostics.ddCoverage}/${diagnostics.ddObservations ?? "n/a"}${pct == null ? "" : `（${pct}%）`}`);
  }
  if (diagnostics.labels?.positives != null) {
    lines.push(`- 主标签正例：${diagnostics.labels.positives}；有标签方差期数：${diagnostics.labels.variancePeriods ?? "n/a"}`);
  }
  if (diagnostics.ddWeakPeriods?.length) {
    lines.push(`- 标签期 DD 不足 3：${diagnostics.ddWeakPeriods.map(item => `${item.period}=${item.ddUsable}/${item.labeled}`).join("、")}`);
  }
  if (diagnostics.ddReasons && Object.keys(diagnostics.ddReasons).length) {
    const reasons = Object.entries(diagnostics.ddReasons).sort((a, b) => b[1] - a[1]).slice(0, 5);
    lines.push(`- DD 缺失原因：${reasons.map(([reason, count]) => `${reason} ${count}`).join(" · ")}`);
  }
  const rows = diagnostics.rows.slice(0, maxRows);
  if (rows.length) {
    for (const row of rows) {
      const tags = [];
      if (row.significantAdjusted === true) tags.push("校正后显著");
      else if (row.significantRaw === true) tags.push("仅原始显著");
      if (finite(row.incrementalAbsIcVsDd)) tags.push(`Δ|IC| vs DD ${row.incrementalAbsIcVsDd > 0 ? "+" : ""}${row.incrementalAbsIcVsDd}`);
      lines.push(`- ${row.factor}：meanIC ${row.meanIc ?? "n/a"}，t ${row.tStat ?? "n/a"}${tags.length ? "（" + tags.join(" · ") + "）" : ""}`);
    }
  } else {
    lines.push("- 没有可报告的因子（样本或标签不足）。");
  }
  const method = diagnostics.multipleTesting;
  if (method && method.familySize != null) {
    lines.push(`- 多重检验：family size ${method.familySize}（nominal ${method.nominalTrials ?? "n/a"}，effective ${method.effectiveTrials ?? "n/a"}，alpha ${method.alpha ?? "n/a"}）`);
  }
  if (diagnostics.adjustedSignificant.length) {
    lines.push(`- 校正后显著：${diagnostics.adjustedSignificant.join("、")}`);
  } else {
    lines.push("- 校正后显著：无（没有因子通过多重检验校正）");
  }
  if (diagnostics.proxyCompanion) {
    const proxy = diagnostics.proxyCompanion;
    lines.push("", "**代理标签伴随诊断（仅用于补 DD 基准；不是主证据）**");
    if (proxy.benchmark && finite(proxy.benchmark.meanIc)) {
      lines.push(`- 代理标签 DD 基准：meanIC ${proxy.benchmark.meanIc}（${proxy.benchmark.periods} 期）`);
    } else {
      lines.push("- 代理标签 DD 基准：仍不可用（逐期截面不足或代理标签不可用）");
    }
    for (const row of proxy.rows.slice(0, 5)) {
      const tags = [];
      if (row.significantAdjusted === true) tags.push("校正后显著");
      if (finite(row.incrementalAbsIcVsDd)) tags.push(`Δ|IC| vs DD ${row.incrementalAbsIcVsDd > 0 ? "+" : ""}${row.incrementalAbsIcVsDd}`);
      lines.push(`- ${row.factor}：meanIC ${row.meanIc ?? "n/a"}，t ${row.tStat ?? "n/a"}${tags.length ? "（" + tags.join(" · ") + "）" : ""}`);
    }
    lines.push("- 代理标签是前瞻 90 天市场表现，不是信用事件；不能替代主标签结论。");
  }
  if (diagnostics.notComputable.length) {
    lines.push("", "**公开面板不可算的引擎分量**（需要经营 intake 数据）：");
    for (const item of diagnostics.notComputable) {
      lines.push(`- ${item.label}：${item.fields.join("、")}`);
    }
  }
  return lines.join("\n");
}