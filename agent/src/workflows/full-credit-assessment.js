/*
 * agent/src/workflows/full-credit-assessment.js — 完整信用评估工作流
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只调用确定性评估工具；TAI/CCI/grade/decision 只来自引擎。
 *   2. 缺字段就列缺口，不插值、不估算、不补 0。
 *   3. 不输出 PD / 预期损失 / 信用额度 / 批准结论。
 */

import { buildChatUserMessage } from "../chat-response-v02.js";

export const FULL_CREDIT_ASSESSMENT_ID = "full-credit-assessment";

export const FULL_CREDIT_ASSESSMENT = Object.freeze({
  id: FULL_CREDIT_ASSESSMENT_ID,
  title: "完整信用评估",
  description: "自然语言/JSON 经营数据 → 校验 → 确定性 TAI/CCI/等级/决策；缺字段列缺口。",
  inputSchema: {
    type: "object",
    properties: {
      prompt: { type: "string", maxLength: 10000 },
      draft: { type: "object" }
    },
    anyOf: [{ required: ["prompt"] }, { required: ["draft"] }],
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

function validationAnswer(validation = {}) {
  const errors = Array.isArray(validation.errors) ? validation.errors : [];
  const missing = Array.isArray(validation.missingInputs) ? validation.missingInputs : [];
  const lines = ["**输入未通过校验**"];
  if (errors.length) {
    lines.push("", "字段错误：", ...errors.slice(0, 8).map(error => `- ${error.field || "input"}：${error.message || "invalid"}`));
  }
  if (missing.length) {
    lines.push("", `仍缺字段（${missing.length}）：${missing.slice(0, 12).join("、")}`);
  }
  lines.push("", "补齐后可以继续评估。");
  return lines.join("\n");
}

export async function runFullCreditAssessment(input = {}, { tools } = {}) {
  if (!tools || typeof tools.execute !== "function") {
    return { ok: false, workflow: FULL_CREDIT_ASSESSMENT_ID, code: "TOOLS_UNAVAILABLE", message: "deterministic tools are not configured" };
  }
  const hasPrompt = typeof input.prompt === "string" && input.prompt.trim().length > 0;
  const hasDraft = input.draft && typeof input.draft === "object" && !Array.isArray(input.draft);
  if (!hasPrompt && !hasDraft) {
    return { ok: false, workflow: FULL_CREDIT_ASSESSMENT_ID, code: "INVALID_INPUT", message: "prompt or draft is required" };
  }
  const steps = [];
  let result;
  let extractedDraft;
  if (hasPrompt) {
    result = await safeExecute(tools, "assess_prompt", { text: input.prompt });
    steps.push({ tool: "assess_prompt", ok: result?.ok !== false && result?.assessed !== false, code: result?.code ?? null });
    extractedDraft = result?.merged ?? result?.extracted ?? {};
  } else {
    const validation = await safeExecute(tools, "validate_draft", { draft: input.draft });
    steps.push({ tool: "validate_draft", ok: validation?.ok !== false, code: validation?.code ?? null });
    result = await safeExecute(tools, "assess_draft", { draft: input.draft });
    steps.push({ tool: "assess_draft", ok: result?.ok !== false && result?.assessed !== false, code: result?.code ?? null });
    extractedDraft = input.draft;
  }
  if (!result || result.ok === false) {
    return {
      ok: false, workflow: FULL_CREDIT_ASSESSMENT_ID, code: result?.code || "ASSESSMENT_FAILED",
      message: result?.message || "assessment tool failed", steps
    };
  }
  if (result.assessed === false) {
    return {
      ok: true, workflow: FULL_CREDIT_ASSESSMENT_ID, status: "invalid-input",
      answer: validationAnswer(result.validation), assessment: null, draft: extractedDraft, steps
    };
  }
  const answer = buildChatUserMessage({
    extractedDraft,
    assessment: result,
    missingByGroup: result.missingByGroup ?? {},
    requiredActions: result.requiredActions ?? []
  });
  return {
    ok: true,
    workflow: FULL_CREDIT_ASSESSMENT_ID,
    status: result.decisionStatus === "insufficient-evidence" ? "insufficient-evidence" : "assessed",
    answer,
    assessment: result,
    draft: result.merged ?? extractedDraft,
    steps
  };
}
