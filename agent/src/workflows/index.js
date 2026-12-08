/*
 * agent/src/workflows/index.js — 冻结工作流注册表
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 工作流只编排已有确定性工具；不新增评分、不写权威字段、不调用模型。
 *   2. 不提供自由规划器：id 必须命中注册表，步骤由文件写死。
 *   3. 未知工作流明确 404；输入不合法明确 400；工具失败逐项披露。
 */

import {
  COMPANY_QUICK_ASSESSMENT, COMPANY_QUICK_ASSESSMENT_ID, runCompanyQuickAssessment
} from "./company-quick-assessment.js";
import {
  PUBLIC_COMPANY_DEEP_DIVE, PUBLIC_COMPANY_DEEP_DIVE_ID, runPublicCompanyDeepDive
} from "./public-company-deep-dive.js";
import {
  QUANT_RESEARCH, QUANT_RESEARCH_ID, runQuantResearch
} from "./quant-research.js";
import {
  FULL_CREDIT_ASSESSMENT, FULL_CREDIT_ASSESSMENT_ID, runFullCreditAssessment
} from "./full-credit-assessment.js";
import {
  PREDICTION_REFEREE, PREDICTION_REFEREE_ID, runPredictionReferee
} from "./prediction-referee.js";
import {
  DATA_HEALTH, DATA_HEALTH_ID, runDataHealth
} from "./data-health.js";

export const WORKFLOW_VERSION = "flowcredit.workflow/v0.1";

export const WORKFLOWS = Object.freeze([
  COMPANY_QUICK_ASSESSMENT,
  PUBLIC_COMPANY_DEEP_DIVE,
  FULL_CREDIT_ASSESSMENT,
  QUANT_RESEARCH,
  PREDICTION_REFEREE,
  DATA_HEALTH
]);

const RUNNERS = Object.freeze({
  [COMPANY_QUICK_ASSESSMENT_ID]: runCompanyQuickAssessment,
  [PUBLIC_COMPANY_DEEP_DIVE_ID]: runPublicCompanyDeepDive,
  [FULL_CREDIT_ASSESSMENT_ID]: runFullCreditAssessment,
  [QUANT_RESEARCH_ID]: runQuantResearch,
  [PREDICTION_REFEREE_ID]: runPredictionReferee,
  [DATA_HEALTH_ID]: runDataHealth
});

export function listWorkflows() {
  return WORKFLOWS.map(workflow => ({
    id: workflow.id,
    title: workflow.title,
    description: workflow.description,
    inputSchema: workflow.inputSchema
  }));
}

export async function runWorkflow(id, input = {}, context = {}) {
  const key = typeof id === "string" ? id.trim() : "";
  const runner = RUNNERS[key];
  if (!runner) {
    return { ok: false, code: "WORKFLOW_NOT_FOUND", status: 404, message: `unknown workflow: ${key || "(empty)"}` };
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, code: "INVALID_INPUT", status: 400, message: "workflow input must be a JSON object" };
  }
  const result = await runner(input, context);
  return { ...result, workflow: result.workflow ?? key };
}
