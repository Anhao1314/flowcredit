/*
 * agent/src/llm/risk-model.js — risk agent 的 LLM 协议适配层
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只做模型调用适配与协议 helper（chat/stream/usage/参数解析/错误分类）；
 *      不执行工具、不写会话、不写审计、不做 consent/降级决策。
 *   2. 不读环境变量、不决定模型默认值；provider 配置归 risk-client.js。
 *   3. 不改变官方 tool-call 协议：参数非法就抛错，由 harness 决定重试或降级。
 *   4. 不缓存、不落盘；同一输入 + 同一 transport 保持可重放。
 */

export const RETRYABLE_MODEL_CODES = Object.freeze(["MODEL_HTTP_ERROR", "MODEL_TIMEOUT", "MODEL_MALFORMED"]);
export const TRUNCATION_NOTE = "（提示：回答达到单轮长度上限，已截断；可继续追问以获取剩余内容。）";

/**
 * 薄适配器：把 risk-client 的 {chat, chatStream, model, configured}
 * 收敛成 harness 只需要的接口。不改变返回形状。
 */
export function createRiskModel(client) {
  if (!client || typeof client.chat !== "function") throw new TypeError("client required");
  return Object.freeze({
    model: client.model ?? null,
    configured: () => (typeof client.configured === "function" ? client.configured() : false),
    supportsStreaming: () => typeof client.chatStream === "function",
    chat: ({ messages, tools = [], signal = null }) => client.chat({ messages, tools, signal }),
    stream: ({ messages, tools = [], signal = null, onDelta = null, onThinking = null }) =>
      client.chatStream({ messages, tools, signal, onDelta, onThinking }),
    isRetryable: error => !error?.code || RETRYABLE_MODEL_CODES.includes(error.code)
  });
}

export function parseToolArguments(rawArguments) {
  if (rawArguments === undefined || rawArguments === null || rawArguments === "") return {};
  if (typeof rawArguments === "object") return rawArguments;
  try { return JSON.parse(rawArguments); }
  catch { throw new TypeError("tool arguments must be valid JSON"); }
}

export function addUsage(total, usage) {
  if (!usage) return total;
  const merged = {
    prompt_tokens: (total?.prompt_tokens ?? 0) + (usage.prompt_tokens ?? 0),
    completion_tokens: (total?.completion_tokens ?? 0) + (usage.completion_tokens ?? 0),
    total_tokens: (total?.total_tokens ?? 0) + (usage.total_tokens ?? 0)
  };
  return merged.total_tokens ? merged : total;
}

/** 长度截断识别：finish_reason=length 时补一条可见提示，避免半句答案被当成完整结论。 */
export function finalAnswer(message, finishReason) {
  const text = typeof message?.content === "string" ? message.content : "";
  const truncated = finishReason === "length";
  return { answer: truncated && text.trim() ? `${text}\n\n${TRUNCATION_NOTE}` : text, truncated };
}