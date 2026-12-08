/*
 * agent/src/risk-assistant.js — 兼容 facade（LLM 层 / harness 层分离后保留的原入口）
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只做 re-export，不实现循环、prompt、工具执行或模型调用。
 *   2. 保持原有公开导出不变：createRiskAssistant、MAX_STEPS_RISK、RETRY_BUDGET_RISK、
 *      SESSION_TTL_MS_RISK、MAX_SESSIONS_RISK、MAX_SESSION_TURNS_RISK、SYSTEM_PROMPT_RISK。
 *   3. 新代码请直接依赖 harness/risk-agent.js 或 llm/*；本文件只服务兼容导入。
 */

export {
  createRiskAssistant,
  MAX_STEPS_RISK,
  MAX_TOOL_CALLS_RISK,
  MAX_TOTAL_TOKENS_RISK,
  MAX_CONTEXT_BYTES_RISK,
  RETRY_BUDGET_RISK,
  SESSION_TTL_MS_RISK,
  MAX_SESSIONS_RISK,
  MAX_SESSION_TURNS_RISK
} from "./harness/risk-agent.js";
export { SYSTEM_PROMPT_RISK } from "./llm/risk-prompt.js";