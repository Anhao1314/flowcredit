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
export function buildFactorDiagnostics(report = {}) {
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

  return {
    version: "flowcredit.factor_diagnostics/v0.1",
    labelStatus: report.labelStatus ?? null,
    labels: report.labels ?? null,
    benchmark: benchmark ? { factor: "dd", periods: benchmark.periods ?? 0, meanIc: benchmark.meanIc ?? null, icir: benchmark.icir ?? null, tStat: benchmark.tStat ?? null } : null,
    multipleTesting: report.multipleTesting?.method ?? null,
    adjustedSignificant: rows.filter(row => row.significantAdjusted === true).map(row => row.factor),
    rawSignificant: rows.filter(row => row.significantRaw === true).map(row => row.factor),
    rows,
    notComputable,
    caveats: [
      "因子 IC 是逐期截面 Rank IC，属探索性统计；样本小。",
      "只有 significantAdjusted=true 才过多重检验校正；raw 显著不算证据。",
      "DD 是结构基准；incrementalAbsIcVsDd 是同一批样本的绝对 IC 差，不是增量检验。",
      "标签非 credit-events-file 时是市场代理，不是信用事件。",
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
    lines.push("- DD 基准：不可用（面板没有足够的市值/波动观测；Δ|IC| vs DD 因此不报告）");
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
  if (diagnostics.notComputable.length) {
    lines.push("", "**公开面板不可算的引擎分量**（需要经营 intake 数据）：");
    for (const item of diagnostics.notComputable) {
      lines.push(`- ${item.label}：${item.fields.join("、")}`);
    }
  }
  return lines.join("\n");
}