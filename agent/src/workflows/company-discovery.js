/*
 * agent/src/workflows/company-discovery.js — 公司公开数据发现
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只调已有确定性工具；不评分、不写权威字段、不调用模型。
 *   2. SEC 查不到就如实返回缺口；不猜、不插值、不补零。
 *   3. partial draft 只补公开字段；用户已给字段优先。
 */

const RESIDUAL_FIELDS = Object.freeze([
  "inputTokensM", "outputTokensM", "gpuHours", "computeSpendUsd",
  "repaymentRatePct", "overdue30Pct", "payingCustomers", "top5ConcentrationPct",
  "validRatePct", "operatingHistoryDays", "dataCoveragePct"
]);

const FIELD_HINTS = Object.freeze({
  inputTokensM: "本月输入 token（百万），例如：64",
  outputTokensM: "本月输出 token（百万），例如：16",
  gpuHours: "本月 GPU 小时，例如：4200",
  computeSpendUsd: "本月算力支出（美元），例如：58000",
  repaymentRatePct: "回款率，例如：96%",
  overdue30Pct: "30 天逾期率，例如：2%",
  payingCustomers: "付费客户数，例如：168",
  top5ConcentrationPct: "前五大客户占比，例如：36%",
  validRatePct: "有效 token 率，例如：94%",
  operatingHistoryDays: "经营天数，例如：720",
  dataCoveragePct: "数据覆盖率，例如：100%"
});

function usd(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "n/a";
  if (Math.abs(value) >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  return `$${value.toLocaleString("en-US")}`;
}

/**
 * 用户只给公司名/代码时，先查 SEC 公开数据，再把 partial draft 留给会话；
 * 只向用户询问公开源确实没有的经营字段。
 */
export async function runCompanyDiscovery(tools, company, draft = null) {
  const result = await tools.execute("assess_public_company", { query: company });
  if (!result?.ok) {
    // 用户已经带了可评估的经营字段时，不要让公开查询失败吞掉正常评估路径。
    const hasOperatingData = draft && Object.keys(draft)
      .some(field => !["label", "periodStart", "periodEnd"].includes(field));
    if (hasOperatingData) return null;
    return {
      status: "tool-result", tool: "assess_public_company",
      answer: `没有查到 ${company} 的 SEC 公开数据。请给我公司全名或股票代码（例如 CoreWeave / CRWV）；如果它不是美国上市公司，直接给经营数据即可。`
    };
  }
  let validation = null;
  try { validation = await tools.execute("validate_draft", { draft: result.draft }); } catch { /* fall back */ }
  const missing = validation?.missingInputs ?? result.missingInputs ?? [];
  const residual = RESIDUAL_FIELDS.filter(field => missing.includes(field)).slice(0, 3);
  const fallbackResidual = residual.length ? residual : missing.filter(field => field !== "label").slice(0, 3);
  const publicDraft = result.draft || {};
  const basis = result.derived?.basis || "latest SEC filing";
  const capital = result.capitalStructure;
  const lines = [
    `**${result.company?.name || company}（${result.company?.ticker || company}）自动发现**`,
    `已从 SEC EDGAR 取到 ${basis} 的公开数据：`,
    `- 月均收入：${usd(publicDraft.revenueUsd)}`,
    `- 现金：${usd(publicDraft.cashAndCashEquivalentsUsd)}`,
    `- 总债务：${usd(publicDraft.totalDebtUsd)}`,
    `- 月均利息：${usd(publicDraft.interestExpenseUsd)}`,
    `- 月均经营利润：${usd(publicDraft.operatingIncomeUsd)}`
  ];
  if (capital) {
    lines.push(`- 资本结构 overlay：score ${capital.score}/100 · CCI cap ${capital.cciCap}（公开数据口径，不是完整 TAI/CCI）`);
  } else {
    lines.push("- 资本结构 overlay：不可用（申报缺少债务/利息字段）");
  }
  if (fallbackResidual.length) {
    lines.push("", `**还差 ${fallbackResidual.length} 项经营数据**（SEC 不披露，不能编）：`);
    fallbackResidual.forEach((field, index) => {
      lines.push(`${index + 1}. ${FIELD_HINTS[field] || field}`);
    });
    lines.push("", "发我这几项后我继续评估；若仍缺关键字段，再告诉你下一批，不会重复问已有数据。");
  } else {
    lines.push("", "公开数据已覆盖当前 intake 的可用字段；可以继续补充经营数据做完整评估。");
  }
  lines.push("", "来源：SEC EDGAR；公开数据只用于资本结构/收入侧，不替代 Token、GPU、回款与客户数据。");
  return {
    status: "tool-result", tool: "assess_public_company",
    company: result.company?.ticker || result.company?.name || company,
    draft: publicDraft,
    capitalStructure: capital ?? null,
    facts: result.facts ?? [],
    answer: lines.join("\n")
  };
}
