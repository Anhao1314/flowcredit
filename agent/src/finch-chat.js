/*
 * agent/src/finch-chat.js — Finch composer 兼容层 v0.1（纯确定性，无模型）
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只做输入归一化与输出投影：不评分、不改引擎、不写权威字段。
 *   2. 输入只接受 composer 形状（根对象仅 content，part 仅 text）；其他形态明确拒绝，不猜测。
 *   3. 投影只搬运引擎已经产出的数字；缺失的分数不补 0、不补 null——由契约压缩层丢弃。
 *   4. 不新增业务结论：nextStep 只取引擎 requiredActions 的原话，不重写、不扩写。
 *   5. 契约与 schema 变更 = 版本升级 + 人工评审；本层不参与校准/回放。
 */

import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

export const FINCH_CHAT_PATH = "/api/v1/finch";
export const FINCH_CHAT_STREAM_PATH = FINCH_CHAT_PATH + "/stream";
export const FINCH_CHAT_SCHEMA_PATH = FINCH_CHAT_PATH + "/schema";
export const FINCH_CHAT_VERSION = "flowcredit.finch_chat/v0.1";
export const FINCH_CHAT_MAX_CHARS = 10_000;

const inputSchema = JSON.parse(readFileSync(new URL("../contracts/finch-chat-input.schema.json", import.meta.url), "utf8"));
const outputSchema = JSON.parse(readFileSync(new URL("../contracts/finch-chat-output.schema.json", import.meta.url), "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validateInput = ajv.compile(inputSchema);
const validateOutput = ajv.compile(outputSchema);

export function finchChatSchemas() {
  return { inputSchema, outputSchema };
}

export function validateFinchChatInput(value) {
  const valid = validateInput(value);
  return { valid, errors: valid ? [] : structuredClone(validateInput.errors ?? []) };
}

export function validateFinchChatOutput(value) {
  const valid = validateOutput(value);
  return { valid, errors: valid ? [] : structuredClone(validateOutput.errors ?? []) };
}

/**
 * composer → prompt。返回 { ok, prompt } 或 { ok:false, errors }。
 * 只拼接 text part；非 text part、额外字段、空文本都拒绝，不静默丢弃。
 */
export function readComposerPrompt(body) {
  const errors = [];
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, errors: [{ path: "/", message: "Request body must be a JSON object." }] };
  }
  for (const key of Object.keys(body)) {
    if (key !== "content") errors.push({ path: "/" + key, message: "Unsupported field; only content is accepted." });
  }
  const content = body.content;
  if (!Array.isArray(content) || !content.length) {
    errors.push({ path: "/content", message: "content must be a non-empty array of parts." });
  } else {
    content.forEach((part, index) => {
      const at = `/content/${index}`;
      if (!part || typeof part !== "object" || Array.isArray(part)) {
        errors.push({ path: at, message: "Part must be an object." });
        return;
      }
      for (const key of Object.keys(part)) {
        if (key !== "type" && key !== "text") errors.push({ path: `${at}/${key}`, message: "Unsupported part field." });
      }
      if (part.type !== "text") {
        errors.push({ path: `${at}/type`, message: "Only text parts are supported." });
        return;
      }
      if (typeof part.text !== "string" || !part.text.trim()) {
        errors.push({ path: `${at}/text`, message: "text must be a non-empty string." });
      }
    });
  }
  if (errors.length) return { ok: false, errors };
  const prompt = content.map(part => part.text.trim()).join("\n");
  if (prompt.length > FINCH_CHAT_MAX_CHARS) {
    return { ok: false, errors: [{ path: "/content", message: `Text must contain 1 to ${FINCH_CHAT_MAX_CHARS} characters.` }] };
  }
  return { ok: true, prompt };
}

/**
 * agent 模式结果 → Finch 输出 data。模型只提供 answer；TAI/CCI/等级/指纹
 * 仍从工具调用里的权威 assessment 搬运，不从模型文本里解析。
 */
export function projectAgentResponse(result = {}) {
  const calls = Array.isArray(result.toolCalls) ? result.toolCalls : [];
  const assessmentCall = [...calls].reverse().find(call => call?.ok && call?.result?.authoritative);
  const assessment = assessmentCall?.result ?? null;
  const answer = typeof result.answer === "string" && result.answer.trim()
    ? result.answer
    : "模型没有返回可展示的回答。";
  const taskStatus = result.assessmentTask?.status;
  const reportedStatus = typeof result.status === "string" ? result.status : null;
  const allowedStatus = new Set(["assessed", "insufficient-evidence", "help", "small-talk", "tool-result",
    "unsupported-scope", "no-assessment", "scenario-unavailable", "ungrounded-external-fact", "invalid-input", "case-conflict"]);
  const status = result.ok === false
    ? result.delivery?.mode === "refuse-external" ? "ungrounded-external-fact"
      : result.code === "SCENARIO_NOT_DELIVERED" ? "scenario-unavailable" : "invalid-input"
    : taskStatus === "completed" ? "assessed"
      : taskStatus === "waiting-for-evidence" ? "insufficient-evidence"
        : reportedStatus && allowedStatus.has(reportedStatus) ? reportedStatus
          : calls.length ? "tool-result" : "tool-result";
  const data = { status, answer, modelUsed: result.modelUsed === true };
  if (typeof result.harnessStatus === "string" && result.harnessStatus) data.harnessStatus = result.harnessStatus;
  if (typeof result.code === "string" && result.code) data.code = result.code;
  if (typeof result.authority === "string" && result.authority) data.authority = result.authority;
  if (typeof result.delivery?.mode === "string" && result.delivery.mode) data.deliveryMode = result.delivery.mode;
  if (result.evidenceProfile && typeof result.evidenceProfile === "object") {
    data.evidence = {
      types: Array.isArray(result.evidenceProfile.types) ? result.evidenceProfile.types : [],
      factCount: result.evidenceProfile.factCount ?? 0,
      unverifiedExternalFact: result.evidenceProfile.unverifiedExternalFact === true
    };
  }
  const source = assessment ?? result;
  for (const field of ["TAI", "CCI"]) {
    if (typeof source[field] === "number" && Number.isFinite(source[field])) data[field] = source[field];
  }
  for (const field of ["riskGrade", "decisionStatus", "readinessStatus"]) {
    if (typeof source[field] === "string" && source[field]) data[field] = source[field];
  }
  if (Array.isArray(source.missingInputs)) {
    const fields = [...new Set(source.missingInputs.filter(item => typeof item === "string" && item))].slice(0, 40);
    if (fields.length) data.missingInputs = fields;
  }
  const action = Array.isArray(source.requiredActions)
    ? source.requiredActions.find(item => item && typeof item.message === "string" && item.message) : null;
  if (action) data.nextStep = action.message;
  const authoritative = assessment?.authoritative ?? null;
  if (typeof source.inputFingerprint === "string" && source.inputFingerprint) data.inputFingerprint = source.inputFingerprint;
  else if (typeof authoritative?.inputFingerprint === "string" && authoritative.inputFingerprint) data.inputFingerprint = authoritative.inputFingerprint;
  if (typeof source.assessmentFingerprint === "string" && source.assessmentFingerprint) data.assessmentFingerprint = source.assessmentFingerprint;
  else if (typeof authoritative?.assessmentFingerprint === "string" && authoritative.assessmentFingerprint) data.assessmentFingerprint = authoritative.assessmentFingerprint;
  if (data.modelUsed && typeof result.model === "string" && result.model) data.model = result.model;
  return data;
}
export function projectChatResponse(chat = {}) {
  const assessment = chat.assessment && typeof chat.assessment === "object" ? chat.assessment : null;
  const answer = typeof chat.answer === "string" && chat.answer.trim()
    ? chat.answer
    : typeof chat.message === "string" && chat.message.trim()
      ? chat.message
      : "请求未返回可展示的回答。";
  const data = { status: chat.status || "invalid-input", answer, modelUsed: false };
  if (typeof chat.tool === "string" && chat.tool) data.tool = chat.tool;

  for (const field of ["TAI", "CCI"]) {
    const value = chat[field];
    if (typeof value === "number" && Number.isFinite(value)) data[field] = value;
  }
  for (const field of ["riskGrade", "decisionStatus", "readinessStatus"]) {
    if (typeof chat[field] === "string" && chat[field]) data[field] = chat[field];
  }
  if (Array.isArray(chat.missingInputs)) {
    const fields = [...new Set(chat.missingInputs.filter(item => typeof item === "string" && item))].slice(0, 40);
    if (fields.length) data.missingInputs = fields;
  }
  const action = Array.isArray(chat.requiredActions) ? chat.requiredActions.find(item => item && typeof item.message === "string" && item.message) : null;
  if (action) data.nextStep = action.message;
  const inputFingerprint = assessment?.inputFingerprint;
  const assessmentFingerprint = assessment?.assessmentFingerprint;
  if (typeof inputFingerprint === "string" && inputFingerprint) data.inputFingerprint = inputFingerprint;
  if (typeof assessmentFingerprint === "string" && assessmentFingerprint) data.assessmentFingerprint = assessmentFingerprint;
  return data;
}