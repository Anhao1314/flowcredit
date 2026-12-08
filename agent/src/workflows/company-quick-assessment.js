/*
 * agent/src/workflows/company-quick-assessment.js — 公司快速评估工作流
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只编排已有确定性工具；不评分、不写权威字段、不调用模型。
 *   2. 公开数据先查 SEC；查不到就如实返回缺口，不猜、不插值。
 *   3. 用户已给字段优先于公开数据；partial draft 只用于后续评估。
 */

import { runCompanyDiscovery } from "./company-discovery.js";

export const COMPANY_QUICK_ASSESSMENT_ID = "company-quick-assessment";

export const COMPANY_QUICK_ASSESSMENT = Object.freeze({
  id: COMPANY_QUICK_ASSESSMENT_ID,
  title: "公司快速评估",
  description: "先查 SEC 公开数据（收入/现金/债务/利息/资本结构），再只问公开源没有的经营字段。",
  inputSchema: {
    type: "object",
    required: ["company"],
    properties: {
      company: { type: "string", minLength: 1, maxLength: 120 },
      draft: { type: "object" }
    },
    additionalProperties: false
  }
});

export async function runCompanyQuickAssessment(input = {}, { tools } = {}) {
  const company = typeof input.company === "string" ? input.company.trim() : "";
  if (!company || company.length > 120) {
    return { ok: false, workflow: COMPANY_QUICK_ASSESSMENT_ID, code: "INVALID_INPUT", message: "company must be a non-empty string (1-120 chars)" };
  }
  if (!tools || typeof tools.execute !== "function") {
    return { ok: false, workflow: COMPANY_QUICK_ASSESSMENT_ID, code: "TOOLS_UNAVAILABLE", message: "deterministic tools are not configured" };
  }
  const result = await runCompanyDiscovery(tools, company, input.draft ?? null);
  if (!result) {
    return {
      ok: false, workflow: COMPANY_QUICK_ASSESSMENT_ID, code: "DISCOVERY_FALLBACK",
      message: "public discovery did not complete; existing draft should continue through the normal assessment path"
    };
  }
  return {
    ok: true,
    workflow: COMPANY_QUICK_ASSESSMENT_ID,
    status: result.status,
    tool: result.tool,
    company: result.company ?? company,
    draft: result.draft ?? null,
    answer: result.answer,
    steps: [
      { tool: "assess_public_company", ok: true },
      { tool: "validate_draft", ok: true }
    ]
  };
}
