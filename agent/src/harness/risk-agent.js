/*
 * agent/src/harness/risk-agent.js — 业务风险对话 harness v0.1.0（有界、非权威、带会话与审计）
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 不写权威层：本函数的一切输出只存在于返回值（注记层），
 *      不存在向 intake/risk/evidence 回写任何字段的代码路径。
 *   2. modelConsent !== true 时绝不触网（consent 门禁在一切模型调用之前），
 *      此时回答来自确定性对话管线（chat-pipeline），数字全部来自确定性工具。
 *   3. 单问工具轮次 ≤ MAX_STEPS_RISK = 4（冻结常量，代码强制，与模型协商无关）；
 *      瞬时模型错误固定重试 ≤ RETRY_BUDGET_RISK = 1 次（冻结常量；配置类错误不重试）。
 *   4. 模型失败 / 超时 / 超步 / 未配置密钥 → 降级为确定性对话管线答案，
 *      绝不编造、绝不部分采纳模型输出。
 *   5. 会话记忆只存问答文本（非权威、TTL 30 分钟、上限 100 会话 × 4 轮），
 *      不存工具结果——数字永远靠重新调用工具落地，防止陈旧数字被复述。
 *   6. 引用（citations）只来自成功工具调用实际返回的 assessmentFingerprint/inputFingerprint，
 *      模型文本中的任何数字不得成为引用。
 *   7. 不用随机数；时钟只经 audit.nowMs() 读取（耗时统计），不进入可重放输出。
 *      同输入 + 同 transport → 同输出（可重放）。
 *   8. 每次回答（含降级/拒答路径）经审计日志落一条仅元数据记录（问题/回答只存哈希）。
 *   9. 流式路径（askRiskStream）：delta 只是注记层模型文本，最终采用 done.result.answer；
 *      权威边界、门禁顺序、重试预算、降级与审计语义与 askRisk 完全一致。
 */

import { createHash } from "node:crypto";
import { AGENT_VERSION } from "../llm/risk-client.js";
import { createRiskModel, parseToolArguments, addUsage, finalAnswer } from "../llm/risk-model.js";
import { buildSystemMessage } from "../llm/risk-prompt.js";
import { TtlSessionStore } from "../../core/session-store.js";
import { RunRecord } from "../../core/run-record.js";
import { INTAKE_SCHEMA_V03 } from "../intake-v03.js";
import { classifyDeterministicIntent, isToolAllowed, allowedFamiliesFor, intentFromTools } from "../risk-intents.js";
import { assessmentTask, createAssessmentCases } from "../assessment-cases.js";
import { evidencePackText, isAssessmentResume } from "../chat-pipeline.js";
import { buildChatUserMessage, buildChatUserMessageEnglish } from "../chat-response-v02.js";
import { researchNotesFor } from "../research/research-notes.js";
import { externalFactSignal, verifyClaims } from "../evidence-profile.js";

export const MAX_STEPS_RISK = 4;
export const RETRY_BUDGET_RISK = 1;
// A model round can contain an arbitrary tool batch; rounds alone do not bound work.
export const MAX_TOOL_CALLS_RISK = 16;
export const MAX_TOTAL_TOKENS_RISK = 32_000;
export const MAX_CONTEXT_BYTES_RISK = 256 * 1024;
export const SESSION_TTL_MS_RISK = 30 * 60 * 1000;
export const MAX_SESSIONS_RISK = 100;
export const MAX_SESSION_TURNS_RISK = 4;

/**
 * Estimated input tokens for one request. The provider only reports usage after a call,
 * so a post-hoc check cannot stop an oversized request; this conservative estimate
 * (bytes / 4, which over-counts CJK) is used as a pre-flight gate.
 */
function estimatedTokens(value) {
  return Math.ceil(Buffer.byteLength(typeof value === "string" ? value : JSON.stringify(value), "utf8") / 4);
}

function budgetViolation(messages, totalUsage, { tools = null, reservedOutputTokens = 0 } = {}) {
  const used = totalUsage?.total_tokens ?? 0;
  const estimate = estimatedTokens(messages) + (tools ? estimatedTokens(tools) : 0);
  if (used + estimate + reservedOutputTokens > MAX_TOTAL_TOKENS_RISK) return "MODEL_TOKEN_BUDGET_EXCEEDED";
  if (Buffer.byteLength(JSON.stringify(messages)) + (tools ? Buffer.byteLength(JSON.stringify(tools)) : 0) > MAX_CONTEXT_BYTES_RISK) {
    return "MODEL_CONTEXT_BUDGET_EXCEEDED";
  }
  return null;
}

/**
 * Declared internal work of an atomic tool. A single outer call can fan out into several
 * deterministic steps; counting only outer calls lets ten calls do fifty units of work.
 */
const TOOL_WORK_WEIGHTS = Object.freeze({ run_quant_research: 5, study_business_question: 3 });
export const MAX_INTERNAL_WORK_RISK = 40;

function toolWork(name) {
  return TOOL_WORK_WEIGHTS[name] ?? 1;
}


/** Numbers the model may legitimately use: user prompt or a tool payload. */
function numericTokens(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return (text.match(/-?\d[\d,]*(?:\.\d+)?/g) || []).map(token => token.replace(/,/g, ""));
}

function requestsAssessment(intent, prompt) {
  return ["facts", "csv", "evidence-pack"].includes(intent) ||
    (intent === "unclear" && /评估|评级|信用风险|交易对手风险|还缺什么证据|assess|credit risk|risk rating/i.test(prompt));
}

/**
 * A dispatched tool only grounds a claim if the domain operation succeeded AND returned
 * substance. "ok:true with an empty payload" is not evidence: a validation that lists
 * missing fields, or a lookup that found nothing, must not make a model claim look sourced.
 */
function toolHasEvidence(call) {
  const result = call?.result;
  if (!call?.ok || !result || result.ok === false || result.assessed === false) return false;
  const substantive = result.authoritative
    || (Array.isArray(result.evidence) && result.evidence.length > 0)
    || (Array.isArray(result.facts) && result.facts.some(fact => fact && fact.value !== null && fact.value !== undefined))
    || (Array.isArray(result.events) && result.events.length > 0)
    || (Array.isArray(result.announcements) && result.announcements.length > 0)
    || (result.commitments && typeof result.commitments === "object" && Object.keys(result.commitments).length > 0)
    || (Array.isArray(result.results) && result.results.length > 0)
    || (Array.isArray(result.candidates) && result.candidates.length > 0)
    || (result.concept && typeof result.concept === "object")
    || (result.overview && typeof result.overview === "object")
    || (typeof result.TAI === "number" && Number.isFinite(result.TAI))
    || (typeof result.value === "number" && Number.isFinite(result.value));
  return Boolean(substantive);
}

/**
 * Evidence gate: only external facts need an external source. A self-contained prompt
 * (numbers supplied by the user, arithmetic, conceptual reasoning) must not be rejected
 * merely because the model did not call a tool. The verifier later labels/redacts any
 * number that is not traceable to the prompt or a tool payload.
 */
function requiresToolEvidence(intent, prompt) {
  return externalFactSignal(prompt, intent);
}

/**
 * Figures that can support a self-contained answer. Years, filing form numbers,
 * dates, CIK/accession-like identifiers and page-ish tokens are not economic inputs.
 */
function meaningfulFigures(prompt) {
  const cleaned = String(prompt || "")
    .replace(/10-[QK]/gi, " ")
    .replace(/\b\d{4}-\d{2}(?:-\d{2})?\b/g, " ")
    .replace(/\b\d{8,}\b/g, " ")
    .replace(/\b(?:19|20)\d{2}\b/g, " ");
  return numericTokens(cleaned).length;
}

const PROMPT_MAX_CHARS = INTAKE_SCHEMA_V03.maxTextLength;
/**
 * deps:
 *   client            risk-client（chat/chatStream，工具调用 + SSE）
 *   registry          createRiskToolRegistry 的 closed registry
 *   audit             createRiskAuditLogger（唯一时钟岛）
 *   deterministicChat ({ prompt, sessionId, requestId }) => { status, body }
 *                     chat-pipeline 的确定性回答（consent 拒答/降级路径共用）
 */
export function createRiskAssistant({ client, registry, audit, deterministicChat, deterministicRouter = null, cases = createAssessmentCases(), sessionTtlMs = SESSION_TTL_MS_RISK, knowledgePack = null } = {}) {
  if (!client || typeof client.chat !== "function") throw new TypeError("client required");
  const model = createRiskModel(client);
  if (!registry || typeof registry.get !== "function") throw new TypeError("registry required");
  if (typeof deterministicChat !== "function") throw new TypeError("deterministicChat required");
  const auditLogger = audit || (() => { throw new TypeError("audit required when no default is provided"); })();
  const sessions = new TtlSessionStore({ ttlMs: sessionTtlMs, maxEntries: MAX_SESSIONS_RISK, now: auditLogger.nowMs, refreshOnRead: true });
  const knowledgeFor = typeof knowledgePack === "function"
    ? prompt => knowledgePack(prompt) || ""
    : () => knowledgePack || "";
  let runSequence = 0;

  function beginRun(kind, startedAt) {
    const run = new RunRecord({ runId: `risk-${kind}-${startedAt}-${++runSequence}`, product: "risk", kind, createdAtMs: startedAt });
    return run.transition("running", { atMs: startedAt, productStatus: "STARTED" });
  }

  function completeRun(run, result, finishedAt) {
    const taskStatus = result.assessmentTask?.status;
    const phase = result.harnessStatus === "aborted" ? "cancelled"
      : taskStatus === "waiting-for-evidence" ? "waiting"
        : result.ok && taskStatus !== "failed" ? "succeeded" : "failed";
    run.transition(phase, { atMs: finishedAt, productStatus: taskStatus ?? result.code ?? result.harnessStatus ?? null });
    return run.snapshot();
  }

  function sessionTurns(sessionId) {
    if (!sessionId) return [];
    const session = sessions.get(sessionId);
    return session ? session.turns.slice(-MAX_SESSION_TURNS_RISK) : [];
  }

  function sessionAppend(sessionId, question, answer) {
    if (!sessionId) return;
    const session = sessions.get(sessionId) || { turns: [] };
    session.turns = [...session.turns, { role: "user", content: question }, { role: "assistant", content: answer }].slice(-MAX_SESSION_TURNS_RISK);
    sessions.set(sessionId, session);
  }

  function beginCase(sessionId, intent, prompt, signal) {
    let current;
    let pending = null;

    function draft() {
      if (current === undefined) current = cases.get(sessionId);
      return pending ?? current?.draft ?? null;
    }

    function argsFor(toolName, args) {
      if (toolName === "assess_prompt") return { ...args, text: prompt, carryDraft: draft() };
      // Once a draft exists, model-retyped input is never the baseline for a sensitivity check.
      if (toolName === "what_if" || toolName === "validate_draft") return { ...args, draft: draft() ?? args.draft };
      return args;
    }

    function observe(toolName, response) {
      if (intent === "what-if" || toolName !== "assess_prompt" || !response?.assessed ||
        !response.matchedFields?.length) return;
      pending = response.merged;
    }

    function deliver(result) {
      if (signal?.aborted) {
        return { ...result, ok: false, harnessStatus: "aborted", code: "MODEL_ABORTED", answer: "",
          assessmentTask: { caseId: sessionId, status: "cancelled" } };
      }

      if (pending && !result.fromDeterministicChat) {
        try {
          if (!cases.save(sessionId, current?.revision ?? 0, pending)) {
            return { ...result, ok: false, code: "CASE_CONFLICT", answer: "这笔评估刚被更新，请根据最新材料重试本次补充。",
              toolCalls: [], citations: [], assessmentTask: { caseId: sessionId, status: "failed" } };
          }
        } catch {
          return { ...result, ok: false, code: "CASE_STORAGE_UNAVAILABLE", answer: "本次材料未能保存，请稍后重试。",
            toolCalls: [], citations: [], assessmentTask: { caseId: sessionId, status: "failed" } };
        }
      }

      if (result.assessmentTask || !result.ok || result.harnessStatus === "aborted") return result;

      // A grounded tool answer or a complete assessment is a finished research product.
      // The intent label must never replace it with an intake template: the model already
      // did the work the template would ask for.
      const authoritativeAnswer = result.toolCalls?.some(call => toolHasEvidence(call) &&
        (call.authoritative?.assessmentFingerprint || call.result?.authoritative?.assessmentFingerprint ||
         typeof call.result?.TAI === "number"));
      const groundedAnswer = result.toolCalls?.some(call => toolHasEvidence(call) &&
        typeof call.result?.answer === "string" && call.result.answer.trim().length > 0);
      const studyAnswer = result.toolCalls?.some(call => call.name === "study_business_question" && call.ok && call.result?.answer);
      if (studyAnswer) return result;

      // External facts must be fetched, not remembered. If the prompt needs a named
      // company/filing fact and no tool supplied one, do not let model prose become the
      // source. This gate sits before the what-if/assessment branches so a score-shaped
      // external question cannot slip through a template.
      if (externalFactSignal(prompt, intent) && !result.toolCalls?.some(toolHasEvidence) && !authoritativeAnswer) {
        return {
          ...result, ok: false, code: "UNGROUNDED_ANSWER", reason: "external-fact",
          harnessStatus: "ungrounded", authority: "model-explanation-only",
          answer: "这个外部事实问题尚未取得可核验的公开证据。请提供公司名称/报告期，或允许我查询公开文件后重试。",
          delivery: { version: "delivery/v0.1", mode: "refuse-external", replaced: Boolean(result.answer?.trim()), source: "refusal", reason: "external-unverified" },
          assessmentTask: { caseId: sessionId, status: "failed" }
        };
      }

      if (intent === "what-if") {
        const scenario = result.toolCalls?.find(call => call.name === "what_if" && call.ok && call.result?.assessed);
        if (scenario) return result;
        if (groundedAnswer || authoritativeAnswer) return result;
        // A sensitivity check on an existing assessment must use the deterministic
        // what_if engine. A self-contained "what if" (no baseline draft) is a normal
        // research question; let the evidence verifier label its assumptions/numbers.
        const baseline = draft();
        if (!baseline || typeof baseline !== "object" || !Object.keys(baseline).length) {
          return {
            ...result,
            authority: result.authority === "tool-backed-explanation" ? result.authority : "model-explanation-only",
            delivery: { version: "delivery/v0.1", mode: "deliver-model-with-caveat", replaced: false, source: "model", reason: "self-contained-scenario" }
          };
        }
        return { ...result, ok: false, answer: "本次情景分析未完成。请确认基准评估和要调整的字段，再重试。",
          assessmentTask: { caseId: sessionId, status: "failed" }, code: "SCENARIO_NOT_DELIVERED" };
      }
      const assessmentCall = (result.toolCalls ?? []).findLast(call =>
        call.ok && ["assess_prompt", "assess_draft"].includes(call.name));
      const assessment = assessmentCall?.result;
      if (assessment?.authoritative?.assessmentFingerprint) {
        const render = /[\u4e00-\u9fff]|^\s*[{`]/.test(prompt) ? buildChatUserMessage : buildChatUserMessageEnglish;
        const rendered = render({
          extractedDraft: assessment.extracted, assessment,
          missingByGroup: assessment.missingByGroup, requiredActions: assessment.requiredActions
        }) + (result.truncated ? `\n\n${TRUNCATION_NOTE}` : "");
        return { ...result, answer: rendered,
        explanation: result.answer?.trim() && result.answer !== rendered ? result.answer : undefined,
        assessmentTask: assessmentTask(sessionId, assessment),
        delivery: { version: "delivery/v0.1", mode: "deliver-tool", replaced: true, source: "tool", reason: "assessment-fingerprint" } };
      }

      if (!requestsAssessment(intent, prompt) || groundedAnswer || authoritativeAnswer) {
        if (requiresToolEvidence(intent, prompt) && !result.toolCalls?.some(toolHasEvidence)) {
          // Do not replace the whole research answer. Keep the explanation, mark the
          // missing external evidence, and let the claim verifier redact untraceable
          // numbers and add the evidence boundary.
          return {
            ...result,
            ...(result.answer?.trim() ? { harnessStatus: "partial-evidence", authority: "model-explanation-only" } : {}),
            externalEvidenceRequired: true,
            delivery: { version: "delivery/v0.1", mode: "deliver-model-with-caveat", replaced: false, source: "model", reason: "external-evidence-partial" }
          };
        }
        return result;
      }

      const publicAssessment = result.toolCalls?.find(call => call.name === "assess_public_company" && call.result?.ok);
      if (publicAssessment) {
        return { ...result, assessmentTask: {
          caseId: sessionId, status: "waiting-for-evidence", missingFields: publicAssessment.result.missingInputs ?? []
        } };
      }
      const validation = assessment?.assessed === false ? assessment.validation
        : result.toolCalls?.findLast(call => call.name === "validate_draft" && call.ok)?.result;
      if (validation) {
        const errors = validation.errors ?? [];
        const missingFields = validation.missingInputs ?? [];
        const gapLines = [
          ...errors.map(error => error.field + ": " + error.message),
          ...(missingFields.length ? ["待补字段：" + missingFields.join("、")] : [])
        ];
        // A validation result describes the draft it was run on, not necessarily the user's
        // question. When the model already produced an answer from the user's own figures,
        // keep that answer and append the gap list instead of replacing the research with
        // an intake template. With no figures and no evidence, the template is the honest
        // output: there is nothing to answer yet.
        const hasConcreteInput = meaningfulFigures(prompt) >= 2 || (result.toolCalls ?? []).some(toolHasEvidence);
        if (result.answer?.trim() && hasConcreteInput) {
          const appended = gapLines.length ? `${result.answer}\n\n${gapLines.join("\n")}` : result.answer;
          return { ...result, answer: appended,
            assessmentTask: { caseId: sessionId, status: "waiting-for-evidence", missingFields, fieldErrors: errors } };
        }
        if (gapLines.length) {
          return { ...result, answer: gapLines.join("\n"),
            assessmentTask: { caseId: sessionId, status: "waiting-for-evidence", missingFields, fieldErrors: errors } };
        }
        return { ...result, answer: "资料校验通过，可以继续运行风险评估。",
          assessmentTask: { caseId: sessionId, status: "waiting-for-evidence", missingFields: [] } };
      }

      const failedTool = result.toolCalls?.find(call => !call.ok || call.result?.ok === false);
      if (failedTool || ["unavailable", "max-steps-reached"].includes(result.harnessStatus)) {
        // Failure feedback must tell the model what failed and what is still usable, so the
        // next turn can correct the path instead of repeating it. The user-facing copy stays
        // short; the structured detail is carried alongside it.
        const succeeded = (result.toolCalls ?? []).filter(toolHasEvidence).map(call => call.name);
        const code = failedTool?.error?.code ?? failedTool?.result?.code ?? result.code ?? "ASSESSMENT_TOOL_FAILED";
        return { ...result, ok: false, code,
          failure: {
            code,
            tool: failedTool?.name ?? null,
            message: failedTool?.error?.message ?? failedTool?.result?.message ?? null,
            usableTools: succeeded,
            retryable: code !== "MODEL_ABORTED" && code !== "INTERNAL_WORK_BUDGET_EXCEEDED"
          },
          answer: "这笔评估未完成。请重试，已提交的有效材料可以继续使用。" + (succeeded.length ? `（已取得：${succeeded.join("、")}）` : ""),
          assessmentTask: { caseId: sessionId, status: "failed" } };
      }
      // A substantive model answer to a self-contained reconciliation (e.g. two supplied
      // figures plus an assessment-shaped verb) must not be replaced by the generic intake
      // template. Keep the answer and attach the missing-field metadata; use the template
      // only when there is no answer or no meaningful economic input.
      const scoreClaim = /TAI|CCI|Risk\s*Grade|风险等级|信用等级/i.test(result.answer || "");
      if (result.answer?.trim() && meaningfulFigures(prompt) >= 2 && !scoreClaim) {
        return {
          ...result,
          assessmentTask: { caseId: sessionId, status: "waiting-for-evidence",
            missingFields: ["label", "periodStart", "periodEnd", "revenueUsd"] },
          delivery: { version: "delivery/v0.1", mode: "deliver-model-with-caveat", replaced: false, source: "model", reason: "self-contained-reconciliation" }
        };
      }
      return { ...result, truncated: false, answer: "这笔评估仍待补资料。请先提供公司名称、评估月份和当月总收入。",
        assessmentTask: { caseId: sessionId, status: "waiting-for-evidence",
          missingFields: ["label", "periodStart", "periodEnd", "revenueUsd"] },
        delivery: { version: "delivery/v0.1", mode: "deliver-template", replaced: Boolean(result.answer?.trim()), source: "template", reason: "no-meaningful-input" } };
    }

    return { argsFor, observe, deliver };
  }

  function citationsFrom(toolCalls) {
    return toolCalls
      .filter(call => call.assessmentFingerprint)
      .map(call => ({ tool: call.name, assessmentFingerprint: call.assessmentFingerprint, inputFingerprint: call.inputFingerprint }));
  }

  /**
   * Deterministic rescue when the model produced no tool evidence: run the shared
   * capability router for the same prompt and keep its grounded answer. This is the
   * same router used when the model is disabled, so it cannot invent company facts.
   * Returns null when the router has nothing better than the model's prose.
   */
  async function routerRescue(prompt, sessionId, signal, principal = "legacy-single-tenant") {
    if (typeof deterministicRouter !== "function") return null;
    try {
      const routed = await deterministicRouter({ prompt, sessionId, signal, principal });
      if (!routed || typeof routed.answer !== "string" || !routed.answer.trim()) return null;
      return {
        answer: routed.answer,
        status: typeof routed.status === "string" ? routed.status : "tool-result",
        authority: routed.assessmentFingerprint ? "deterministic-tools" : "deterministic-router",
        toolCalls: [{
          step: 1, name: routed.tool || "deterministic-router", ok: true,
          assessmentFingerprint: routed.assessmentFingerprint ?? null,
          inputFingerprint: routed.inputFingerprint ?? null,
          result: routed, error: null
        }],
        citations: []
      };
    } catch {
      return null;
    }
  }

  /**
   * One bounded repair turn. The verifier names the failing claims; the model may
   * correct or remove them, but may not add new unsupported numbers. If the repair
   * does not reduce the error count, the original (redacted) answer is kept.
   */
  async function reviewAndRepair(result, { prompt, intent, signal = null, startedAt = null, modelConsent = false } = {}) {
    if (!result.answer || ["deterministic-tools", "deterministic-chat"].includes(result.authority) ||
        result.delivery?.mode === "refuse-external") return result;
    let review = verifyClaims({ answer: result.answer, prompt, toolCalls: result.toolCalls ?? [], intent });
    let usage = result.usage ?? null;
    let repair = null;
    if (review.errors.length) {
      const before = review.errors.length;
      const findingLines = review.errors.slice(0, 6).map(finding => `- ${finding.code}: ${finding.message}`).join("\n");
      // Local verification is allowed without consent; a repair is a new provider call.
      // modelUsed records historical execution, not the origin of a replacement answer.
      if (modelConsent !== true || !model.configured() || result.modelUsed !== true || signal?.aborted ||
          result.delivery?.reason === "router-rescue") {
        repair = { attempted: false, reason: modelConsent !== true ? "NO_MODEL_CONSENT" : "MODEL_REPAIR_UNAVAILABLE" };
      } else if (startedAt && Date.now() - startedAt > 60_000) {
        repair = { attempted: false, reason: "TIME_BUDGET" };
      } else {
      const messages = [
        { role: "system", content: "You are correcting an economic research answer. Fix only the claims listed by the verifier. Do not add new numbers that are not in the user prompt or tool payloads. If a number cannot be supported, remove it or write [未核实]. Keep the useful analysis and state assumptions." },
        { role: "user", content: `Question:\n${prompt}\n\nOriginal answer:\n${result.answer}\n\nVerifier findings:\n${findingLines}\n\nReturn the corrected answer only.` }
      ];
      if (!budgetViolation(messages, usage, { reservedOutputTokens: 800 })) {
        try {
          const response = await model.chat({ messages, tools: [], signal });
          const repaired = typeof response?.message?.content === "string" ? response.message.content.trim() : "";
          if (repaired) {
            const second = verifyClaims({ answer: repaired, prompt, toolCalls: result.toolCalls ?? [], intent });
            usage = addUsage(usage, response.usage);
            const beforePlaceholders = (result.answer.match(/\[未核实\]/g) || []).length;
            const afterPlaceholders = (repaired.match(/\[未核实\]/g) || []).length;
            const deniesSuppliedData = meaningfulFigures(prompt) >= 2 &&
              /未提供任何具体数值|没有提供.{0,8}(?:数值|数据)|no specific (?:numbers|data)/i.test(repaired);
            if (second.errors.length < before && afterPlaceholders <= beforePlaceholders && !deniesSuppliedData) {
              review = second;
              repair = { attempted: true, accepted: true, before, after: second.errors.length };
            } else {
              repair = { attempted: true, accepted: false, before, after: second.errors.length };
            }
          }
        } catch {
          repair = { attempted: true, accepted: false, error: "MODEL_REPAIR_FAILED" };
        }
      } else {
        repair = { attempted: false, reason: "BUDGET" };
      }
      }
    }
    const answer = review.answer + (review.boundary && !review.answer.includes("**证据边界**") ? review.boundary : "");
    return {
      ...result, answer, usage,
      evidenceProfile: review.evidenceProfile,
      claimFindings: review.findings,
      ...(review.errors.length ? {
        authority: "model-explanation-only",
        claimWarnings: review.errors.slice(0, 8).map(finding => finding.message)
      } : {}),
      ...(review.evidenceProfile.unverifiedExternalFact && result.harnessStatus === "ok" ? { harnessStatus: "partial-evidence" } : {}),
      delivery: result.delivery || { version: "delivery/v0.1", mode: "deliver-model-with-caveat", replaced: false, source: "model", reason: "model-explanation" },
      ...(repair ? { repair } : {})
    };
  }

  /** 确定性回答：chat-pipeline 的结果包装成 agent 结果（含工具轨迹，供产物卡渲染）。 */
  async function deterministicResult({ prompt, sessionId, requestId, harnessStatus, code = null, note, signal, priorCalls = [], principal = "legacy-single-tenant" }) {
    if (priorCalls.some(call => ["assess_prompt", "assess_draft"].includes(call.name) &&
      call.ok && call.result?.authoritative?.assessmentFingerprint)) {
      return { ok: true, harnessStatus, code, note, answer: "", toolCalls: [], steps: 0, citations: citationsFrom(priorCalls),
        usage: null, sessionId, agentVersion: AGENT_VERSION, model: model.model, modelUsed: false, authority: "deterministic-tools" };
    }
    // Deterministic fallback may use the same capability router as the Finch entry. This
    // keeps public filings, HKEX, governance, operating research and quant research
    // reachable when the model is disabled; it never invents an answer.
    if (typeof deterministicRouter === "function") {
      try {
        const routed = await deterministicRouter({ prompt, sessionId, requestId, signal, principal });
        if (routed && typeof routed.answer === "string" && routed.answer.trim()) {
          const routedStatus = typeof routed.status === "string" ? routed.status : "tool-result";
          return {
            ok: true, harnessStatus, code, note, answer: routed.answer,
            toolCalls: [{
              step: 1, name: routed.tool || "deterministic-router", ok: true,
              assessmentFingerprint: routed.assessmentFingerprint ?? null,
              inputFingerprint: routed.inputFingerprint ?? null,
              result: routed, error: null
            }],
            steps: 1, citations: [], usage: null, sessionId: sessionId ?? null,
            agentVersion: AGENT_VERSION, model: model.model, modelUsed: false,
            authority: routed.assessmentFingerprint ? "deterministic-tools" : "deterministic-router",
            status: routedStatus
          };
        }
      } catch { /* fall through to the canonical chat pipeline */ }
    }
    let chat;
    try {
      chat = await deterministicChat({ prompt, sessionId, requestId, signal });
    } catch (error) {
      return {
        ok: false, harnessStatus: "unavailable", code: "DETERMINISTIC_PIPELINE_ERROR",
        answer: "", toolCalls: [], steps: 0, citations: [], usage: null,
        sessionId: sessionId ?? null, agentVersion: AGENT_VERSION, model: model.model, modelUsed: false,
        authority: "none", note: `确定性管线失败：${String(error?.message || error)}`
      };
    }
    const body = chat.body || {};
    const toolCalls = [];
    let step = 1;
    if (body.parsedFields !== undefined || body.extractedDraft !== undefined) {
      toolCalls.push({
        step: step++, name: "extract_from_text", ok: true,
        assessmentFingerprint: null, inputFingerprint: null,
        result: {
          draft: body.extractedDraft ?? {}, matchedFields: body.parsedFields ?? [],
          warnings: body.parserWarnings ?? []
        },
        error: null
      });
    }
    if (body.assessment && typeof body.assessment === "object") {
      toolCalls.push({
        step: step++, name: "assess_draft", ok: true,
        assessmentFingerprint: body.assessment.assessmentFingerprint ?? null,
        inputFingerprint: body.assessment.inputFingerprint ?? null,
        result: body.assessment,
        error: null
      });
    }
    return {
      ok: chat.status < 400 && body.assessmentTask?.status !== "failed", harnessStatus, code: body.assessmentTask?.code ?? code,
      fromDeterministicChat: true,
      ...(body.assessmentTask ? { assessmentTask: body.assessmentTask } : {}),
      ...(body.evidenceReceipt ? { evidenceReceipt: body.evidenceReceipt } : {}),
      answer: body.answer ?? body.message ?? "",
      toolCalls, steps: toolCalls.length,
      citations: citationsFrom(toolCalls),
      usage: null, sessionId: body.sessionId ?? sessionId ?? null,
      agentVersion: AGENT_VERSION, model: model.model, modelUsed: false,
      authority: toolCalls.some(call => call.assessmentFingerprint) ? "deterministic-tools" : "deterministic-chat",
      status: body.status ?? null,
      note
    };
  }

  async function askRisk({ prompt, modelConsent = false, sessionId = null, signal = null, principal = "legacy-single-tenant" } = {}) {
    const startedAt = auditLogger.nowMs();
    const run = beginRun("ask", startedAt);
    const requestId = `risk-${startedAt}-${runSequence}`;
    // 意图层 v0.1：确定性意图（高置信才判定）；其余交回模型，unclear 不施加工具限制。
    const intentInfo = typeof prompt === "string" ? classifyDeterministicIntent(prompt) : { intent: "unclear" };
    const turnCase = beginCase(sessionId, intentInfo.intent, prompt, signal);
    const finish = async result => {
      const { fromDeterministicChat, ...delivery } = turnCase.deliver(result);
      result = delivery;
      // Grounded rescue: when the model produced no tool evidence for an external-fact
      // question, the shared capability router may still answer with public facts. It
      // cannot invent data, and it never overrides a tool-backed answer.
      if (!result.toolCalls?.some(toolHasEvidence) && externalFactSignal(prompt, intentInfo.intent)) {
        const rescued = await routerRescue(prompt, sessionId, signal, principal);
        if (rescued) result = { ...result, ...rescued, ok: true, delivery: { version: "delivery/v0.1", mode: "deliver-tool", replaced: true, source: "tool", reason: "router-rescue" } };
      }
      const finalIntent = intentInfo.intent !== "unclear"
        ? { intent: intentInfo.intent, intentSource: intentInfo.confidence === "semantic" ? "semantic" : "deterministic" }
        : { intent: intentFromTools(result.toolCalls ?? []), intentSource: "derived" };
      const enriched = { ...result, ...finalIntent };
      // Verify claims on prose answers. Deterministic risk/chat products keep their
      // authoritative render; model explanations and tool-backed prose are checked
      // against the prompt and structured tool payloads.
      if (enriched.answer && !["deterministic-tools", "deterministic-chat"].includes(enriched.authority) &&
          enriched.delivery?.mode !== "refuse-external") {
        Object.assign(enriched, await reviewAndRepair(enriched, { prompt, intent: finalIntent.intent, signal, startedAt, modelConsent }));
      }
      if (enriched.ok && enriched.harnessStatus === "ok" && enriched.answer) sessionAppend(sessionId, prompt, enriched.answer);
      const finishedAt = auditLogger.nowMs();
      auditLogger.write({
        run: completeRun(run, enriched, finishedAt),
        sessionId: sessionId ? createHash("sha256").update(sessionId).digest("hex") : null, question: prompt, answer: enriched.answer ?? "",
        harnessStatus: enriched.harnessStatus ?? null, code: enriched.code ?? null,
        toolCalls: enriched.toolCalls ?? [], steps: enriched.steps ?? null,
        usage: enriched.usage ?? null, model: model.model, agentVersion: AGENT_VERSION,
        intent: enriched.intent, intentSource: enriched.intentSource,
        delivery: enriched.delivery ?? null, repair: enriched.repair ?? null,
        durationMs: finishedAt - startedAt
      });
      return enriched;
    };

    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > PROMPT_MAX_CHARS) {
      return await finish({ ok: false, code: "INVALID_PROMPT", harnessStatus: "not-requested", answer: "", toolCalls: [], steps: 0, citations: [], usage: null, sessionId, agentVersion: AGENT_VERSION, model: model.model });
    }

    if (evidencePackText(prompt) || isAssessmentResume(prompt)) {
      return await finish(await deterministicResult({ prompt, sessionId, requestId, signal, principal, harnessStatus: "not-requested" }));
    }

    // 门禁一：consent——false 时连 transport 都不应被调用；回答来自确定性对话管线。
    if (modelConsent !== true) {
      const result = await deterministicResult({
        prompt, sessionId, requestId, signal, principal, harnessStatus: "not-requested",
        note: "未获得 modelConsent=true：不发送任何文本到模型；以上为确定性对话管线回答，工具轨迹仅供产物卡展示。"
      });
      return await finish(result);
    }

    // 门禁二：未配置密钥 → 降级，不触网。
    if (!model.configured()) {
      const result = await deterministicResult({
        prompt, sessionId, requestId, signal, principal, harnessStatus: "unconfigured", code: "HARNESS_UNCONFIGURED",
        note: "未配置 DEEPSEEK_API_KEY：以上为确定性对话管线回答；模型编排需配置密钥。"
      });
      return await finish(result);
    }

    const messages = [
      { role: "system", content: buildSystemMessage(intentInfo.intent, knowledgeFor(prompt)) },
      ...sessionTurns(sessionId),
      { role: "user", content: prompt }
    ];
    const toolCalls = [];
    let steps = 0;
    let totalUsage = null;
    let workUnits = 0;

    for (let step = 1; step <= MAX_STEPS_RISK; step += 1) {
      if (signal?.aborted) return await finish({ ok: false, harnessStatus: "aborted", code: "MODEL_ABORTED", answer: "",
        toolCalls, steps, citations: citationsFrom(toolCalls), usage: totalUsage, sessionId, agentVersion: AGENT_VERSION, model: model.model, modelUsed: false });
      const budgetCode = budgetViolation(messages, totalUsage);
      if (budgetCode) return await finish({ ok: false, harnessStatus: "budget-exceeded", code: budgetCode,
        answer: "研究达到本轮资源上限。已执行的工具结果保留，请缩小问题范围后继续。", toolCalls, steps,
        citations: citationsFrom(toolCalls), usage: totalUsage, sessionId, agentVersion: AGENT_VERSION, model: model.model, modelUsed: false });
      let message = null;
      let lastError = null;
      let finishReason = null;
      // 瞬时错误固定重试 ≤ RETRY_BUDGET_RISK 次；配置类/场景耗尽类错误不重试。
      for (let attempt = 0; attempt <= RETRY_BUDGET_RISK; attempt += 1) {
        try {
          const response = await model.chat({ messages, tools: registry.schemas, signal });
          message = response.message;
          finishReason = response.finishReason ?? null;
          totalUsage = addUsage(totalUsage, response.usage);
          break;
        } catch (error) {
          lastError = error;
          const retryable = model.isRetryable(error);
          if (!retryable) break;
        }
      }
      if (!message) {
        const status = lastError?.code === "HARNESS_UNCONFIGURED" ? "unconfigured" : "unavailable";
        const result = await deterministicResult({
          prompt, sessionId, requestId, signal, priorCalls: toolCalls, harnessStatus: status, code: lastError?.code || "MODEL_ERROR",
          note: "回答为确定性对话管线答案；模型不可用时的降级路径，数字全部来自确定性工具。"
        });
        return await finish({ ...result, toolCalls: [...toolCalls, ...result.toolCalls], steps: steps + result.toolCalls.length });
      }

      if (Array.isArray(message.tool_calls) && message.tool_calls.length) {
        if (toolCalls.length + message.tool_calls.length > MAX_TOOL_CALLS_RISK) {
          return await finish({ ok: false, harnessStatus: "budget-exceeded", code: "TOOL_CALL_BUDGET_EXCEEDED",
            answer: "本轮工具调用数量超过资源上限；该批调用未执行。请缩小问题范围后继续。",
            toolCalls, steps, citations: citationsFrom(toolCalls), usage: totalUsage, sessionId, agentVersion: AGENT_VERSION, model: model.model, modelUsed: false });
        }
        const pendingWork = message.tool_calls.reduce((sum, c) => sum + toolWork(c?.function?.name), 0);
        if (workUnits + pendingWork > MAX_INTERNAL_WORK_RISK) {
          return await finish({ ok: false, harnessStatus: "budget-exceeded", code: "INTERNAL_WORK_BUDGET_EXCEEDED",
            answer: "本轮研究工作量超过资源上限；该批调用未执行。请缩小研究范围后继续。",
            toolCalls, steps, citations: citationsFrom(toolCalls), usage: totalUsage, sessionId, agentVersion: AGENT_VERSION, model: model.model, modelUsed: false });
        }
        workUnits += pendingWork;
        steps = step;
        messages.push({ role: "assistant", content: message.content ?? null, tool_calls: message.tool_calls });
        for (const call of message.tool_calls) {
          const tool = registry.get(call?.function?.name);
          let result;
          if (!tool) {
            result = { ok: false, error: "TOOL_NOT_IN_REGISTRY", message: "only registered deterministic tools are callable" };
          } else {
            try {
              signal?.throwIfAborted();
              let toolArgs = parseToolArguments(call?.function?.arguments);
              toolArgs = turnCase.argsFor(tool.name, toolArgs);
              if (!isToolAllowed(intentInfo.intent, tool.name)) {
                // 意图层 v0.1：确定性意图下的跨域工具调用直接拒绝（家族级边界，交模型纠正路由）。
                result = {
                  ok: false, tool: tool.name, error: "INTENT_TOOL_MISMATCH",
                  message: `tool "${tool.name}" is outside the detected intent "${intentInfo.intent}" (allowed families: ${(allowedFamiliesFor(intentInfo.intent) || []).join(", ") || "none"})`
                };
              } else {
                result = { ok: true, tool: tool.name, result: await tool.execute(toolArgs, { signal, sessionId, prompt, principal }) };
              }
            } catch (error) {
              result = { ok: false, tool: call?.function?.name, error: "TOOL_EXECUTION_ERROR", message: String(error?.message || error) };
            }
          }
          if (result.ok) turnCase.observe(tool?.name, result.result);
          const authoritative = result?.result?.authoritative ?? null;
          toolCalls.push({
            step, name: call?.function?.name ?? null, ok: result.ok,
            assessmentFingerprint: authoritative?.assessmentFingerprint ?? null,
            inputFingerprint: authoritative?.inputFingerprint ?? null,
            // 对话内产物卡片用：工具原始结果（仅本地展示；不进入持久层）
            result: result.ok ? result.result : null,
            error: result.ok ? null : { code: result.error, message: result.message ?? null }
          });
          messages.push({ role: "tool", tool_call_id: call?.id ?? `call-${step}`, content: JSON.stringify(result) });
        }
        continue;
      }

      const { answer, truncated } = finalAnswer(message, finishReason);
      if (!toolCalls.length && intentInfo.intent === "facts") {
        return await finish(await deterministicResult({ prompt, sessionId, requestId, signal, harnessStatus: "ok" }));
      }
      if (!answer.trim()) {
        const result = await deterministicResult({
          prompt, sessionId, requestId, signal, priorCalls: toolCalls, harnessStatus: "unavailable", code: "MODEL_EMPTY_ANSWER",
          note: "回答为确定性对话管线答案；模型返回为空时的降级路径。"
        });
        return await finish({ ...result, toolCalls: [...toolCalls, ...result.toolCalls], steps: steps + result.toolCalls.length });
      }
      return await finish({
        ok: true, harnessStatus: "ok",
        answer, truncated, toolCalls, steps,
        citations: citationsFrom(toolCalls),
        usage: totalUsage, sessionId,
        agentVersion: AGENT_VERSION, model: model.model, modelUsed: true,
        authority: toolCalls.some(toolHasEvidence) ? "tool-backed-explanation" : "model-explanation-only",
        note: "回答为模型对权威工具输出的编排与解释（注记层，非权威）；与工具输出冲突的数字一律以工具为准。"
      });
    }

    // 超步截断：模型仍在要求工具调用 → 降级，不继续。
    const result = await deterministicResult({
      prompt, sessionId, requestId, signal, priorCalls: toolCalls, harnessStatus: "max-steps-reached", code: "MAX_STEPS_EXCEEDED",
      note: "回答为确定性对话管线答案；模型超出工具轮次预算时的降级路径。"
    });
    return await finish({ ...result, toolCalls: [...toolCalls, ...result.toolCalls], steps: steps + result.toolCalls.length });
  }

  async function askRiskStream({ prompt, modelConsent = false, sessionId = null, onEvent = () => {}, signal = null, principal = "legacy-single-tenant" } = {}) {
    const startedAt = auditLogger.nowMs();
    const run = beginRun("ask-stream", startedAt);
    const requestId = `risk-${startedAt}-${runSequence}`;
    const intentInfo = typeof prompt === "string" ? classifyDeterministicIntent(prompt) : { intent: "unclear" };
    const researchMode = intentInfo.intent === "what-if" ? "what-if" : "assessment";
    const emit = event => { try { onEvent(event); } catch { /* 观察者异常不污染主流程 */ } };
    let reasoning = "";
    const think = (text, source) => {
      if (!text) return;
      reasoning += (reasoning ? "\n" : "") + text;
      emit({ type: "thinking", text, ...(source ? { source } : {}) });
    };
    const turnCase = beginCase(sessionId, intentInfo.intent, prompt, signal);
    const finish = async result => {
      const { fromDeterministicChat, ...delivery } = turnCase.deliver(result);
      result = delivery;
      if (!result.toolCalls?.some(toolHasEvidence) && externalFactSignal(prompt, intentInfo.intent)) {
        const rescued = await routerRescue(prompt, sessionId, signal, principal);
        if (rescued) result = { ...result, ...rescued, ok: true, delivery: { version: "delivery/v0.1", mode: "deliver-tool", replaced: true, source: "tool", reason: "router-rescue" } };
      }
      if (reasoning) result.reasoning = reasoning;
      const finalIntent = intentInfo.intent !== "unclear"
        ? { intent: intentInfo.intent, intentSource: intentInfo.confidence === "semantic" ? "semantic" : "deterministic" }
        : { intent: intentFromTools(result.toolCalls ?? []), intentSource: "derived" };
      const enriched = { ...result, ...finalIntent };
      if (enriched.answer && !["deterministic-tools", "deterministic-chat"].includes(enriched.authority) &&
          enriched.delivery?.mode !== "refuse-external") {
        Object.assign(enriched, await reviewAndRepair(enriched, { prompt, intent: finalIntent.intent, signal, startedAt, modelConsent }));
      }
      if (enriched.ok && enriched.harnessStatus === "ok" && enriched.answer) sessionAppend(sessionId, prompt, enriched.answer);
      const finishedAt = auditLogger.nowMs();
      auditLogger.write({
        run: completeRun(run, enriched, finishedAt),
        sessionId: sessionId ? createHash("sha256").update(sessionId).digest("hex") : null, question: prompt, answer: enriched.answer ?? "",
        harnessStatus: enriched.harnessStatus ?? null, code: enriched.code ?? null,
        toolCalls: enriched.toolCalls ?? [], steps: enriched.steps ?? null,
        usage: enriched.usage ?? null, model: model.model, agentVersion: AGENT_VERSION,
        intent: enriched.intent, intentSource: enriched.intentSource,
        delivery: enriched.delivery ?? null, repair: enriched.repair ?? null,
        durationMs: finishedAt - startedAt
      });
      emit({ type: "done", result: enriched });
      return enriched;
    };

    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > PROMPT_MAX_CHARS) {
      think("[route] prompt 无效 → 直接拒绝（INVALID_PROMPT），不调用模型与工具");
      return await finish({ ok: false, code: "INVALID_PROMPT", harnessStatus: "not-requested", answer: "", toolCalls: [], steps: 0, citations: [], usage: null, sessionId, agentVersion: AGENT_VERSION, model: model.model });
    }

    if (evidencePackText(prompt) || isAssessmentResume(prompt)) {
      return await finish(await deterministicResult({ prompt, sessionId, requestId, signal, principal, harnessStatus: "not-requested" }));
    }

    if (modelConsent !== true) {
      think("[route] modelConsent=false → 确定性管线：parser v0.3 解析 → 引擎计算；任何文本都不会发送给模型");
      const result = await deterministicResult({
        prompt, sessionId, requestId, signal, principal, harnessStatus: "not-requested",
        note: "未获得 modelConsent=true：不发送任何文本到模型；以上为确定性对话管线回答，工具轨迹仅供产物卡展示。"
      });
      return await finish(result);
    }

    if (!model.configured()) {
      think("[route] 已同意但未配置 DEEPSEEK_API_KEY → 降级为确定性管线；模型编排不可用，结果仍由工具产出");
      const result = await deterministicResult({
        prompt, sessionId, requestId, signal, principal, harnessStatus: "unconfigured", code: "HARNESS_UNCONFIGURED",
        note: "未配置 DEEPSEEK_API_KEY：以上为确定性对话管线回答；模型编排需配置密钥。"
      });
      return await finish(result);
    }

    think("[route] modelConsent=true → agent 循环：4 步工具轮预算，工具输出权威，模型只做编排与叙述；思考链=路由说明 + 研究底稿 + 模型 reasoning（如有）");
    if (!model.supportsStreaming()) {
      // 无流式能力的 client：退化为一次性 askRisk（自身写审计），此处不再重复写。
      const result = await askRisk({ prompt, modelConsent: true, sessionId, signal });
      emit({ type: "done", result });
      return result;
    }

    const messages = [
      { role: "system", content: buildSystemMessage(intentInfo.intent, knowledgeFor(prompt)) },
      ...sessionTurns(sessionId),
      { role: "user", content: prompt }
    ];
    const toolCalls = [];
    let steps = 0;
    let totalUsage = null;
    let workUnits = 0;
    let researchNotesEmitted = false;

    for (let step = 1; step <= MAX_STEPS_RISK; step += 1) {
      if (signal?.aborted) return await finish({ ok: false, harnessStatus: "aborted", code: "MODEL_ABORTED", answer: "",
        toolCalls, steps, citations: citationsFrom(toolCalls), usage: totalUsage, sessionId, agentVersion: AGENT_VERSION, model: model.model, modelUsed: false });
      const budgetCode = budgetViolation(messages, totalUsage);
      if (budgetCode) return await finish({ ok: false, harnessStatus: "budget-exceeded", code: budgetCode,
        answer: "研究达到本轮资源上限。已执行的工具结果保留，请缩小问题范围后继续。", toolCalls, steps,
        citations: citationsFrom(toolCalls), usage: totalUsage, sessionId, agentVersion: AGENT_VERSION, model: model.model, modelUsed: false });
      let message = null;
      let lastError = null;
      let emittedDelta = false;
      let finishReason = null;
      for (let attempt = 0; attempt <= RETRY_BUDGET_RISK; attempt += 1) {
        emittedDelta = false;
        try {
          const response = await model.stream({
            messages, tools: registry.schemas, signal,
            onDelta: text => {
              emittedDelta = true;
              if (!requestsAssessment(intentInfo.intent, prompt)) emit({ type: "delta", text });
            },
            onThinking: text => think(text)
          });
          message = response.message;
          finishReason = response.finishReason ?? null;
          totalUsage = addUsage(totalUsage, response.usage);
          break;
        } catch (error) {
          lastError = error;
          if (emittedDelta) break; // 已吐过部分文本：重试会造成重复内容，直接收尾
          const retryable = model.isRetryable(error);
          if (!retryable) break;
        }
      }
      if (!message) {
        if (lastError?.code === "MODEL_ABORTED") {
          return await finish({ ok: false, harnessStatus: "aborted", code: "MODEL_ABORTED", answer: "", toolCalls, steps, citations: [], usage: totalUsage, sessionId, agentVersion: AGENT_VERSION, model: model.model, note: "已停止生成；本轮不进入会话记忆。" });
        }
        think(`[route] 模型不可用（${lastError?.code || "MODEL_ERROR"}）→ 降级为确定性管线：工具结果直接编排为回答`);
        const status = lastError?.code === "HARNESS_UNCONFIGURED" ? "unconfigured" : "unavailable";
        const result = await deterministicResult({
          prompt, sessionId, requestId, signal, priorCalls: toolCalls, harnessStatus: status, code: lastError?.code || "MODEL_ERROR",
          note: "回答为确定性对话管线答案；模型不可用时的降级路径，数字全部来自确定性工具。"
        });
        return await finish({ ...result, toolCalls: [...toolCalls, ...result.toolCalls], steps: steps + result.toolCalls.length });
      }

      if (Array.isArray(message.tool_calls) && message.tool_calls.length) {
        if (toolCalls.length + message.tool_calls.length > MAX_TOOL_CALLS_RISK) {
          return await finish({ ok: false, harnessStatus: "budget-exceeded", code: "TOOL_CALL_BUDGET_EXCEEDED",
            answer: "本轮工具调用数量超过资源上限；该批调用未执行。请缩小问题范围后继续。",
            toolCalls, steps, citations: citationsFrom(toolCalls), usage: totalUsage, sessionId, agentVersion: AGENT_VERSION, model: model.model, modelUsed: false });
        }
        const pendingWork = message.tool_calls.reduce((sum, c) => sum + toolWork(c?.function?.name), 0);
        if (workUnits + pendingWork > MAX_INTERNAL_WORK_RISK) {
          return await finish({ ok: false, harnessStatus: "budget-exceeded", code: "INTERNAL_WORK_BUDGET_EXCEEDED",
            answer: "本轮研究工作量超过资源上限；该批调用未执行。请缩小研究范围后继续。",
            toolCalls, steps, citations: citationsFrom(toolCalls), usage: totalUsage, sessionId, agentVersion: AGENT_VERSION, model: model.model, modelUsed: false });
        }
        workUnits += pendingWork;
        steps = step;
        if (emittedDelta && !requestsAssessment(intentInfo.intent, prompt)) emit({ type: "reset" }); // 工具轮的前导文本不是最终回答，通知展示层清空
        messages.push({ role: "assistant", content: message.content ?? null, tool_calls: message.tool_calls });
        const before = toolCalls.length;
        for (const call of message.tool_calls) {
          const tool = registry.get(call?.function?.name);
          let result;
          if (!tool) {
            result = { ok: false, error: "TOOL_NOT_IN_REGISTRY", message: "only registered deterministic tools are callable" };
          } else {
            try {
              signal?.throwIfAborted();
              let toolArgs = parseToolArguments(call?.function?.arguments);
              // 实时渲染：工具开始执行即发出 toolStart（含参数摘要，截断防泄漏大载荷）
              const argsPreview = JSON.stringify(toolArgs ?? {}).slice(0, 160);
              emit({ type: "toolStart", step, name: tool.name, argsPreview });
              toolArgs = turnCase.argsFor(tool.name, toolArgs);
              if (!isToolAllowed(intentInfo.intent, tool.name)) {
                // 意图层 v0.1：确定性意图下的跨域工具调用直接拒绝（家族级边界，交模型纠正路由）。
                result = {
                  ok: false, tool: tool.name, error: "INTENT_TOOL_MISMATCH",
                  message: `tool "${tool.name}" is outside the detected intent "${intentInfo.intent}" (allowed families: ${(allowedFamiliesFor(intentInfo.intent) || []).join(", ") || "none"})`
                };
              } else {
                // 长工具（SEC 面板/回放/校准）执行期间每 2s 发一次 liveness，避免 SSE 静默。
                const toolStartedAt = auditLogger.nowMs();
                const progressTimer = setInterval(() => {
                  emit({ type: "toolProgress", step, name: tool.name, elapsedMs: auditLogger.nowMs() - toolStartedAt });
                }, 2000);
                progressTimer.unref?.();
                try {
                  result = { ok: true, tool: tool.name, result: await tool.execute(toolArgs, { signal, sessionId, prompt, principal }) };
                } finally {
                  clearInterval(progressTimer);
                }
              }
            } catch (error) {
              result = { ok: false, tool: call?.function?.name, error: "TOOL_EXECUTION_ERROR", message: String(error?.message || error) };
            }
          }
          if (result.ok) turnCase.observe(tool?.name, result.result);
          const authoritative = result?.result?.authoritative ?? null;
          toolCalls.push({
            step, name: call?.function?.name ?? null, ok: result.ok,
            assessmentFingerprint: authoritative?.assessmentFingerprint ?? null,
            inputFingerprint: authoritative?.inputFingerprint ?? null,
            // 对话内产物卡片用：工具原始结果（仅本地展示；不进入持久层）
            result: result.ok ? result.result : null,
            error: result.ok ? null : { code: result.error, message: result.message ?? null }
          });
          messages.push({ role: "tool", tool_call_id: call?.id ?? `call-${step}`, content: JSON.stringify(result) });
        }
        if (!researchNotesEmitted) {
          const completed = toolCalls.slice(before);
          const assessmentCall = completed.find(call => (call.name === "assess_prompt" || call.name === "assess_draft") && call.ok && call.result && (call.result.assessed === true || call.result.authoritative));
          const whatIfCall = completed.find(call => call.name === "what_if" && call.ok && call.result && call.result.assessed === true);
          if (researchMode === "assessment" && assessmentCall) {
            for (const note of researchNotesFor("facts")) think(note, "research");
            researchNotesEmitted = true;
          } else if (researchMode === "what-if" && whatIfCall) {
            for (const note of researchNotesFor("what-if")) think(note, "research");
            researchNotesEmitted = true;
          }
        }
        emit({ type: "tool", step, calls: toolCalls.slice(before), started: Array.isArray(message.tool_calls) ? message.tool_calls.map(c => c?.function?.name ?? null) : [] });
        continue;
      }

      const { answer, truncated } = finalAnswer(message, finishReason);
      if (!toolCalls.length && intentInfo.intent === "facts") {
        return await finish(await deterministicResult({ prompt, sessionId, requestId, signal, harnessStatus: "ok" }));
      }
      if (!answer.trim()) {
        think("[route] 模型返回为空 → 降级为确定性管线回答");
        const result = await deterministicResult({
          prompt, sessionId, requestId, signal, priorCalls: toolCalls, harnessStatus: "unavailable", code: "MODEL_EMPTY_ANSWER",
          note: "回答为确定性对话管线答案；模型返回为空时的降级路径。"
        });
        return await finish({ ...result, toolCalls: [...toolCalls, ...result.toolCalls], steps: steps + result.toolCalls.length });
      }
      return await finish({
        ok: true, harnessStatus: "ok",
        answer, truncated, toolCalls, steps,
        citations: citationsFrom(toolCalls),
        usage: totalUsage, sessionId,
        agentVersion: AGENT_VERSION, model: model.model, modelUsed: true,
        ...(reasoning ? { reasoning } : {}),
        authority: toolCalls.some(toolHasEvidence) ? "tool-backed-explanation" : "model-explanation-only",
        note: "回答为模型对权威工具输出的编排与解释（注记层，非权威）；与工具输出冲突的数字一律以工具为准。"
      });
    }

    think("[route] 超出 4 步工具轮预算 → 降级为确定性管线回答（不弃用已产生的工具结果）");
    const result = await deterministicResult({
      prompt, sessionId, requestId, signal, priorCalls: toolCalls, harnessStatus: "max-steps-reached", code: "MAX_STEPS_EXCEEDED",
      note: "回答为确定性对话管线答案；模型超出工具轮次预算时的降级路径。"
    });
    return await finish({ ...result, toolCalls: [...toolCalls, ...result.toolCalls], steps: steps + result.toolCalls.length });
  }

  return { askRisk, askRiskStream, maxSteps: MAX_STEPS_RISK, maxToolCalls: MAX_TOOL_CALLS_RISK,
    maxTotalTokens: MAX_TOTAL_TOKENS_RISK, maxContextBytes: MAX_CONTEXT_BYTES_RISK,
    retryBudget: RETRY_BUDGET_RISK, agentVersion: AGENT_VERSION };
}
