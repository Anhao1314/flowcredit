/*
 * agent/src/workflows/public-company-deep-dive.js — 公开公司深挖工作流
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只读公开申报/公告；不抓取未验证网页、不推断未披露数字。
 *   2. 资本结构 overlay 与承诺/治理分开披露；不把治理事件当信用事件。
 *   3. 查询失败逐项披露，不用空值或零值掩盖。
 */

import { runCompanyDiscovery } from "./company-discovery.js";

export const PUBLIC_COMPANY_DEEP_DIVE_ID = "public-company-deep-dive";

export const PUBLIC_COMPANY_DEEP_DIVE = Object.freeze({
  id: PUBLIC_COMPANY_DEEP_DIVE_ID,
  title: "公开公司深挖",
  description: "SEC 财务事实 + 资本结构 overlay + 算力/租赁承诺 + 治理事件，全部带来源与缺口。",
  inputSchema: {
    type: "object",
    required: ["company"],
    properties: { company: { type: "string", minLength: 1, maxLength: 120 } },
    additionalProperties: false
  }
});

function usd(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "n/a";
  if (Math.abs(value) >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  return `$${value.toLocaleString("en-US")}`;
}

async function safeExecute(tools, name, args) {
  try {
    return await tools.execute(name, args);
  } catch (error) {
    return { ok: false, code: error?.code || "TOOL_EXECUTION_ERROR", message: String(error?.message || error) };
  }
}

export async function runPublicCompanyDeepDive(input = {}, { tools } = {}) {
  const company = typeof input.company === "string" ? input.company.trim() : "";
  if (!company || company.length > 120) {
    return { ok: false, workflow: PUBLIC_COMPANY_DEEP_DIVE_ID, code: "INVALID_INPUT", message: "company must be a non-empty string (1-120 chars)" };
  }
  if (!tools || typeof tools.execute !== "function") {
    return { ok: false, workflow: PUBLIC_COMPANY_DEEP_DIVE_ID, code: "TOOLS_UNAVAILABLE", message: "deterministic tools are not configured" };
  }
  const base = await runCompanyDiscovery(tools, company);
  if (!base) {
    return { ok: false, workflow: PUBLIC_COMPANY_DEEP_DIVE_ID, code: "SEC_DISCOVERY_FAILED", message: `no SEC public data found for ${company}` };
  }
  const steps = [
    { tool: "assess_public_company", ok: true },
    { tool: "validate_draft", ok: true }
  ];
  const sections = [base.answer];

  const commitments = await safeExecute(tools, "fetch_public_commitments", { query: company });
  steps.push({ tool: "fetch_public_commitments", ok: commitments?.ok === true, code: commitments?.code ?? null });
  if (commitments?.ok && commitments.commitments) {
    const c = commitments.commitments;
    const coverage = c.commitmentCoverageConservativeX;
    sections.push([
      "**算力/租赁承诺（申报文本抽取）**",
      `- 总承诺：${usd(c.aggregateCommittedSpendUsd)}`,
      `- 未来 12 个月：${usd(c.twelveMonthCommittedSpendUsd)}`,
      `- 流动性：${usd(c.liquidityUsd)}`,
      `- 保守覆盖：${coverage == null ? "n/a" : coverage + "x"}`,
      commitments.filing ? `- 来源：${commitments.filing.form || "filing"} · filed ${commitments.filing.filed || "n/a"}` : "- 来源：未返回申报元数据",
      "",
      "文本抽取为 documented 级，弱于 XBRL；抽不到即 null，不补零。"
    ].filter(Boolean).join("\n"));
  } else {
    sections.push(`**算力/租赁承诺**\n未取到：${commitments?.message || commitments?.code || "connector unavailable"}。`);
  }

  const governance = await safeExecute(tools, "query_governance_events", { query: company });
  steps.push({ tool: "query_governance_events", ok: governance?.ok === true, code: governance?.code ?? null });
  if (governance?.ok) {
    const events = Array.isArray(governance.events) ? governance.events : [];
    sections.push([
      "**治理 / 关键人事件（8-K Item 5.02）**",
      events.length
        ? events.slice(0, 6).map(event => `- ${event.eventDate || event.date || "n/a"}：${event.person || event.title || "n/a"}（${event.role || event.type || "event"}）`).join("\n")
        : "- 已核验 overlay 中没有事件；这不等于没有发生。",
      "",
      "治理事件不是信用事件标签，不改变 TAI/CCI。"
    ].join("\n"));
  } else {
    sections.push(`**治理 / 关键人事件**\n未取到：${governance?.message || governance?.code || "connector unavailable"}。`);
  }

  return {
    ok: true,
    workflow: PUBLIC_COMPANY_DEEP_DIVE_ID,
    status: "tool-result",
    company: base.company ?? company,
    draft: base.draft ?? null,
    answer: sections.join("\n\n"),
    steps,
    data: {
      commitments: commitments?.ok ? commitments.commitments ?? null : null,
      governanceEvents: governance?.ok ? (governance.events ?? []) : null
    }
  };
}
