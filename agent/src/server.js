import { createHash, randomUUID } from "node:crypto";
import { createReadStream, readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { MODEL, RELEASE_VERSION } from "./constants.js";
import { RULE_VERSION_V021 } from "./rules-v021.js";
import { HarnessBrain } from "./llm/annotation-brain.js";
import { SafeLogger } from "./logger.js";
import { SessionStore } from "./session-store.js";
import { PRODUCT_VERSION_V03, INTAKE_SCHEMA_V03 } from "./intake-v03.js";
import { FixedWindowRateLimiter, bearerAuthorized, clientKey, isProtectedApi, networkConfig, securityConfig } from "./security.js";
import { IdempotencyStore } from "./idempotency-store.js";
import {
  FINCH_CONTRACT_HEADER, FINCH_CONTRACT_VERSION, FINCH_RESPONSE_MAX_BYTES,
  finchRequestFingerprint, finchSchemas, isFinchContractRequest,
  isPublicAssessRequest, isPublicChatRequest, PUBLIC_API_VERSION, PUBLIC_ASSESS_PATH, PUBLIC_CHAT_PATH, PUBLIC_SCHEMA_PATH, validateFinchAssessInput
} from "./finch-contract.js";
import { summarizeEvidenceStatus } from "./evidence-status.js";
import { createConnectorRegistry } from "./connectors/contract.js";
import { createCsvConnector, buildMonthlyDraftFromCsv } from "./connectors/csv.js";
import { createEvidencePackConnector } from "./connectors/evidence-pack.js";
import { RunRecord } from "../core/run-record.js";
import { readJsonBody } from "../core/http-util.js";
import { createAssessmentService, withTimeout } from "./assessment-service.js";
import { createChatPipeline } from "./chat-pipeline.js";
import { researchSchemas, validateFinchResearchOutput } from "./finch-research-contract.js";
import {
  FINCH_CHAT_MAX_CHARS, FINCH_CHAT_PATH, FINCH_CHAT_SCHEMA_PATH, FINCH_CHAT_STREAM_PATH, FINCH_CHAT_VERSION,
  finchChatSchemas, projectAgentResponse, projectChatResponse, readComposerPrompt, validateFinchChatOutput
} from "./finch-chat.js";
import { routeFinchIntent } from "./finch-intents.js";
import { createResearchHistory } from "./research-history.js";
import { RESEARCH_PATH, RESEARCH_VERSION, studyBusinessQuestion, validateResearchRequest } from "./business-research.js";
import { createRiskToolRegistry } from "./risk-tools.js";
import { createOperatingResearchTool } from "./operating-research-tool.js";
import { GATEWAY_PATH, GATEWAY_VERSION, createGatewayIdentity, createResearchOwnership, createUnifiedGateway, researchIdFor, principalResearchId } from "./unified-gateway.js";
import { runQuantResearch } from "./workflows/quant-research.js";
import { createSecEdgarConnector } from "./connectors/sec-edgar.js";
import { createSecFilingsConnector } from "./connectors/sec-filings.js";
import { createHkexConnector } from "./connectors/hkex.js";
import { createPriceFeed } from "./connectors/prices.js";
import { createResearchService } from "./research/panel.js";
import { loadPredictionLedgerFile, DEFAULT_PREDICTIONS_FILE } from "./research/predictions.js";
import { loadCreditEventsFile, DEFAULT_CREDIT_EVENTS_FILE } from "./research/credit-events.js";
import { loadGovernanceEventsFile, DEFAULT_GOVERNANCE_EVENTS_FILE } from "./research/governance-events.js";
import { loadComputeGraphFile, DEFAULT_COMPUTE_GRAPH_FILE } from "./knowledge/compute-graph.js";
import { createAssessmentCases, mergeCaseDraft } from "./assessment-cases.js";
import { createFinchContext } from "./finch-context.js";
import { createRiskAssistant } from "./risk-assistant.js";
import { formatEconomicKnowledge } from "./economic-knowledge.js";
import { createRiskClient } from "./llm/risk-client.js";
import { createFinchBudgetTransport, FINCH_PROVIDER_MODEL } from "./llm/finch-budget.js";
import { createRiskAuditLogger } from "./audit-risk.js";
import { WORKFLOW_VERSION, listWorkflows, runWorkflow } from "./workflows/index.js";

const AGENT_ASK_PATH = "/api/v1/agent/ask";
const AGENT_STREAM_PATH = "/api/v1/agent/ask/stream";
const CHAT_PAGE_PATH = "/chat";
const FINCH_CHAT_PAGE_PATH = "/finch-chat";
const WORKFLOWS_PATH = "/api/v1/workflows";
const FINCH_ASSESS_PATH = "/api/finch/assess";
const FINCH_AGENT_PATH = "/api/finch/agent";
// 公开演示入口：同源页面用，不带 Bearer；只允许确定性路径，永远不触发模型。
const FINCH_DEMO_PATH = "/api/web/finch";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SITE_ROOT = resolve(process.env.FC_SITE_ROOT || "/site");
const CHAT_HTML_PATH = process.env.FC_CHAT_HTML || join(ROOT, "console", "chat.html");
const FINCH_CHAT_HTML_PATH = process.env.FC_FINCH_CHAT_HTML || join(ROOT, "console", "finch-chat.html");
const RUNTIME_ROOT = resolve(process.env.FC_RUNTIME_ROOT || join(ROOT, "..", "..", "fc-agent", "runtime"));
const BODY_LIMIT = 64 * 1024;
const sessions = new SessionStore();
const logger = new SafeLogger(join(RUNTIME_ROOT, "logs"));
const brain = new HarnessBrain({});
// 连接器注册表：默认注册 CSV 与证据包（均为 documented 级）；REST/第三方连接器需显式注册。
const connectors = createConnectorRegistry([createCsvConnector(), createEvidencePackConnector()]);

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2"
};

function hash(value) { return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16); }
function stamp() { return new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC"; }

// Finch Direct API rejects null, empty strings, empty arrays and empty objects even when a schema
// permits them. Contract responses are therefore compacted recursively at the single assembly exit;
// legitimate business values such as 0 and false are preserved.
function isEmptyContractValue(value) {
  return value === null || value === "" || (Array.isArray(value) && value.length === 0) ||
    (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0);
}
function compactContractValue(value) {
  if (Array.isArray(value)) {
    const items = [];
    for (const item of value) {
      const compacted = compactContractValue(item);
      if (!isEmptyContractValue(compacted)) items.push(compacted);
    }
    return items;
  }
  if (value && typeof value === "object") {
    const compacted = {};
    for (const [key, child] of Object.entries(value)) {
      const next = compactContractValue(child);
      if (!isEmptyContractValue(next)) compacted[key] = next;
    }
    return compacted;
  }
  return value;
}
function sendJson(res, status, body, requestId, options = {}) {
  const timestamp = options.timestamp || new Date().toISOString();
  const schemaVersion = options.schemaVersion || body.schemaVersion || body.productVersion || body.ruleVersion || PRODUCT_VERSION_V03;
  const canonicalVersion = options.apiVersion ? { apiVersion: options.apiVersion } : { contractVersion: FINCH_CONTRACT_VERSION };
  let output;
  if (status >= 400) {
    const supplied = body.error;
    const message = typeof supplied === "string" ? supplied : supplied?.message || "Request failed.";
    const code = body.errorCode || supplied?.code || (status === 401 ? "UNAUTHORIZED" : status === 413 ? "PAYLOAD_TOO_LARGE" : status === 429 ? "RATE_LIMIT_EXCEEDED" : status === 404 ? "NOT_FOUND" : status === 504 ? "UPSTREAM_TIMEOUT" : status === 502 ? "UPSTREAM_UNAVAILABLE" : "INVALID_INPUT");
    const details = body.errorDetails || supplied?.details || body.fieldErrors || [];
    output = options.canonical
      ? { ok: false, ...canonicalVersion, schemaVersion, requestId: body.requestId || requestId, timestamp, error: { code, message, details } }
      : { ...body, ok: false, schemaVersion, requestId: body.requestId || requestId, timestamp, error: { code, message, details } };
    delete output.errorCode;
    delete output.errorDetails;
  } else {
    const data = { ...(options.canonicalData || body) };
    delete data.requestId;
    output = options.canonical
      ? { ok: true, ...canonicalVersion, schemaVersion, requestId: body.requestId || requestId, timestamp, data }
      : { ...body, ok: true, schemaVersion, requestId: body.requestId || requestId, timestamp, data };
    if (options.meta) output.meta = options.meta;
  }
  if (options.canonical && schemaVersion !== RESEARCH_VERSION) output = compactContractValue(output);
  if (status < 400 && schemaVersion === RESEARCH_VERSION && !validateFinchResearchOutput(output).valid) {
    status = 502;
    output = { ok: false, ...canonicalVersion, schemaVersion, requestId, timestamp,
      error: { code: "RESEARCH_OUTPUT_INVALID", message: "Research response did not match its published schema.", details: [] } };
  }
  let text = JSON.stringify(output);
  if (options.maxBytes && Buffer.byteLength(text) > options.maxBytes) {
    status = 502;
    output = {
      ok: false, ...(options.canonical ? canonicalVersion : {}), schemaVersion,
      requestId: body.requestId || requestId, timestamp,
      error: { code: "RESPONSE_TOO_LARGE", message: "Assessment response exceeds the contract size limit.", details: [] }
    };
    if (options.canonical) output = compactContractValue(output);
    text = JSON.stringify(output);
  }
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"
  });
  res.end(text);
  return output;
}

function idempotencyKey(req) {
  const value = req.headers["idempotency-key"];
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(value)) {
    const error = new Error("Idempotency-Key must contain 1 to 128 URL-safe characters.");
    error.code = "INVALID_IDEMPOTENCY_KEY";
    throw error;
  }
  return value;
}

function acceptsJson(req) {
  return /^application\/json(?:\s*;|$)/i.test(String(req.headers["content-type"] || ""));
}

async function readJson(req) {
  return readJsonBody(req, BODY_LIMIT);
}

function researchEnvelope(prompt) {
  if (!prompt.trimStart().startsWith("{")) return null;
  try {
    const value = JSON.parse(prompt);
    return value && Object.keys(value).length === 1 && Object.hasOwn(value, "research") ? value : null;
  } catch { return null; }
}

async function handleV03Assessment(req, requestId, context) {
  const body = await readJson(req);
  const contractMode = isFinchContractRequest(req);
  const publicMode = isPublicAssessRequest(req);
  const key = idempotencyKey(req);
  const operation = async () => {
    // Finch A2A 兼容：listing 契约以 {"prompt":"..."} 调用；assess 端点直接接受并走 chat 路径。
    // 这是 prompt 单字段输入的兼容层，不改变 draft 评估契约。
    if (publicMode && typeof body.prompt === "string" && body.draft === undefined) {
      const research = researchEnvelope(body.prompt);
      if (research) {
        const result = validateResearchRequest(research.research);
        if (!result.ok) return { status: 400, schemaVersion: RESEARCH_VERSION, body: {
          errorCode: "INVALID_INPUT", error: "Invalid research request.", errorDetails: result.errors
        } };
        const data = await context.studyBusinessQuestion(result.input);
        return { status: 200, schemaVersion: RESEARCH_VERSION, body: data, requestId, timestamp: new Date().toISOString() };
      }
      const chatBody = { prompt: body.prompt };
      if (typeof body.sessionId === "string" && body.sessionId) chatBody.sessionId = body.sessionId;
      const chat = await context.chatPipeline.buildChatPayload(chatBody, requestId);
      return { status: chat.status, body: chat.body, requestId, timestamp: new Date().toISOString() };
    }
    if (contractMode || publicMode) {
      const contractValidation = validateFinchAssessInput(body);
      if (!contractValidation.valid) return {
        status: 400,
        body: {
          errorCode: publicMode ? "INVALID_INPUT" : "CONTRACT_SCHEMA_INVALID",
          error: publicMode ? "Request does not match the FlowCredit assessment input schema." : "Request does not match the Finch assessment input schema.",
          errorDetails: contractValidation.errors
        }
      };
    }
    const response = await context.assessmentService.assess(body, requestId);
    return { ...response, requestId, timestamp: new Date().toISOString() };
  };
  if (!key) return operation();
  const scope = publicMode ? "public-v1" : contractMode ? "finch-v01" : "internal-v03";
  const stored = await context.idempotency.execute(`${scope}:${key}`, finchRequestFingerprint(body), operation);
  return { ...stored.value, replayed: stored.replayed };
}

function responseMeta(body) {
  const used = Boolean(body?.modelAnalysis || body?.modelReview);
  return {
    release: RELEASE_VERSION,
    engine: RULE_VERSION_V021,
    intake: PRODUCT_VERSION_V03,
    modelLayer: { used, model: used ? MODEL : null }
  };
}

async function serveResearch(req, res, requestId, context) {
  const canonical = { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: RESEARCH_VERSION };
  // The principal guard consumes the body before delegating; reuse it instead of reading twice.
  const body = context.preParsedBody ?? await readJson(req);
  const result = validateResearchRequest(body);
  if (!result.ok) {
    return sendJson(res, 400, { errorCode: "INVALID_INPUT", error: "Invalid research request.", errorDetails: result.errors }, requestId, canonical);
  }
  const key = idempotencyKey(req);
  const operation = () => withTimeout(context.studyBusinessQuestion(result.input), context.security.invocationTimeoutMs);
  let data;
  if (key) {
    const stored = await context.idempotency.execute("research-v1:" + key, finchRequestFingerprint(body), operation);
    data = stored.value;
    res.setHeader("Idempotency-Replayed", String(stored.replayed));
  } else data = await operation();
  return sendJson(res, 200, data, requestId, { ...canonical, maxBytes: FINCH_RESPONSE_MAX_BYTES });
}

/**
 * Finch composer 的 SSE 版本：{content:[{type:"text"}]} → agent harness 事件流。
 * 页面用它实现 Codex 式实时 trace；非流式 /api/v1/finch 保持不变。
 */
async function serveFinchChatStream(req, res, requestId, context) {
  const body = await readJson(req);
  const parsed = readComposerPrompt(body);
  if (!parsed.ok) {
    return sendJson(res, 400, {
      errorCode: "INVALID_INPUT", error: "Request does not match the Finch chat input schema.", errorDetails: parsed.errors
    }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
  }
  const rawSession = req.headers["x-flowcredit-session"];
  let sessionId = null;
  if (rawSession != null) {
    if (typeof rawSession !== "string" || !rawSession.trim() || rawSession.length > 80) {
      return sendJson(res, 400, {
        errorCode: "INVALID_SESSION", error: "X-FlowCredit-Session must be a non-empty string of at most 80 characters."
      }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
    }
    sessionId = rawSession.trim();
  }
  const modelConsent = /^(1|true|yes|on)$/i.test(String(req.headers["x-flowcredit-model-consent"] || ""));
  const modelRequired = /^(1|true|yes|on)$/i.test(String(req.headers["x-flowcredit-model-required"] || ""));
  if (!modelConsent) {
    return sendJson(res, 400, {
      errorCode: "MODEL_CONSENT_REQUIRED", error: "Streaming chat requires X-FlowCredit-Model-Consent: true."
    }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
  }
  if (modelRequired && !(typeof context.riskClient?.configured === "function" && context.riskClient.configured())) {
    return sendJson(res, 503, {
      errorCode: "MODEL_REQUIRED_UNAVAILABLE", error: "DeepSeek API 未配置或不可用；当前请求要求必须走模型编排。"
    }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
  }
  if (typeof context.riskAgent?.askRiskStream !== "function") {
    return sendJson(res, 503, {
      errorCode: "STREAM_UNAVAILABLE", error: "Agent streaming is not available on this server."
    }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
  }

  const controller = new AbortController();
  res.once("close", () => controller.abort());
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store",
    "Connection": "keep-alive", "X-Accel-Buffering": "no"
  });
  let ended = false;
  const writeEvent = payload => {
    if (ended) return;
    try { res.write(`data: ${JSON.stringify(payload)}\n\n`); }
    catch { ended = true; }
  };
  const heartbeat = setInterval(() => {
    if (ended) return;
    try { res.write(": ping\n\n"); }
    catch { ended = true; }
  }, 10_000);
  heartbeat.unref?.();
  try {
    await withTimeout(
      context.riskAgent.askRiskStream({
        prompt: parsed.prompt, modelConsent: true, sessionId,
        onEvent: event => writeEvent(event), signal: controller.signal
      }),
      Math.max(context.security.invocationTimeoutMs, 120_000), "INVOCATION_TIMEOUT"
    );
  } catch (error) {
    controller.abort();
    writeEvent({
      type: "done",
      result: {
        ok: false, harnessStatus: "unavailable",
        code: error.code === "INVOCATION_TIMEOUT" ? "INVOCATION_TIMEOUT" : "STREAM_ERROR",
        answer: "", toolCalls: [], steps: 0, citations: [], usage: null,
        assessmentTask: { caseId: sessionId, status: "failed" },
        sessionId, agentVersion: "risk-agent/v0.1.0", model: null,
        note: "流式请求失败：" + String(error?.message || error)
      }
    });
  }
  clearInterval(heartbeat);
  ended = true;
  res.end();
  return null;
}

async function serveChat(req, res, requestId, context) {
  const canonical = { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: PRODUCT_VERSION_V03 };
  const body = await readJson(req);
  const result = await context.chatPipeline.buildChatPayload(body, requestId);
  if (result.status !== 200) {
    return sendJson(res, result.status, result.body, requestId, canonical);
  }
  return sendJson(res, 200, result.body, requestId, { ...canonical, maxBytes: FINCH_RESPONSE_MAX_BYTES, meta: responseMeta(result.body) });
}

/**
 * Finch composer 入口：{content:[{type:"text",text}]} → 确定性 chat → 投影后的 data。
 * 无模型调用；幂等键作用在归一化后的 prompt 上。输出再过一次 schema，防止投影漂移。
 */
async function serveFinchChat(req, res, requestId, context, { publicDemo = false, preflight = false } = {}) {
  const body = await readJson(req);
  const parsed = readComposerPrompt(body);
  if (!parsed.ok) {
    return sendJson(res, 400, {
      errorCode: "INVALID_INPUT", error: "Request does not match the Finch chat input schema.", errorDetails: parsed.errors
    }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
  }
  // 多轮会话走 header，不写进 body：composer 根对象只能有 content，body 加字段会被 Finch 判定为非聊天形状。
  const directResearch = !publicDemo && context.finchReleaseOnly;
  const singleTurnMode = directResearch || (!publicDemo && context.finchTextConsentEnabled);
  if (singleTurnMode) {
    const canonical = { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION };
    // Preview buyers share a credential, not a proven buyer identity.
    // Do not reuse caller-supplied state.
    if (req.headers["x-flowcredit-session"] != null || req.headers["idempotency-key"] != null) {
      return sendJson(res, 400, { errorCode: "FINCH_STATE_UNSUPPORTED",
        error: "This preview accepts single-turn requests without session or idempotency identifiers." }, requestId, canonical);
    }
    if (!directResearch && body.content.length !== 1) {
      return sendJson(res, 400, { errorCode: "FINCH_SINGLE_TEXT_REQUIRED",
        error: "授权和问题须放在同一条文本中。Use a single text part for both consent and question." }, requestId, canonical);
    }
    // The dedicated release accepts plain questions. Strip only an exact legacy prefix.
    const lines = parsed.prompt.split(/\r?\n/);
    const consentLines = ["我同意将本次问题及必要研究上下文发送给 DeepSeek API。",
      "I consent to sending this request and necessary research context to the DeepSeek API."];
    const legacyPrefix = consentLines.includes(lines[0].trim());
    if (!directResearch && !legacyPrefix) {
      const message = /[\u3400-\u9fff]/.test(parsed.prompt)
        ? "未调用模型。仅在同意时按以下两行格式提交，替换第二行为你的问题。请勿提交敏感信息。\n" + consentLines[0] + "\n请解释经营收入的含义。"
        : "No model call was made. Only if you agree, use this format and replace line two with your question. Omit sensitive information.\n" + consentLines[1] + "\nExplain revenue.";
      return sendJson(res, 400, { errorCode: "MODEL_CONSENT_REQUIRED", error: message }, requestId, canonical);
    }
    const question = legacyPrefix ? lines.slice(1).join("\n").trim() : parsed.prompt;
    if (!question) {
      return sendJson(res, 400, { errorCode: "FINCH_QUESTION_REQUIRED",
        error: "请填写研究问题。Please enter a research question." }, requestId, canonical);
    }
    parsed.prompt = question;
  }
  const rawSession = req.headers["x-flowcredit-session"];
  let sessionId = null;
  if (rawSession != null) {
    if (typeof rawSession !== "string" || !rawSession.trim() || rawSession.length > 80) {
      return sendJson(res, 400, {
        errorCode: "INVALID_SESSION", error: "X-FlowCredit-Session must be a non-empty string of at most 80 characters."
      }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
    }
    sessionId = rawSession.trim();
  }
  // Dedicated Finch research uses server policy. Other modes keep the existing header or text opt-in.
  // 公开演示强制关闭模型：不信任浏览器传来的 consent/required，避免匿名请求消耗模型额度。
  const modelConsent = !publicDemo && (singleTurnMode || /^(1|true|yes|on)$/i.test(String(req.headers["x-flowcredit-model-consent"] || "")));
  const modelRequired = !publicDemo && (singleTurnMode || /^(1|true|yes|on)$/i.test(String(req.headers["x-flowcredit-model-required"] || "")));
  if (preflight) {
    // Same input and routing checks as invocation. Advisory only: never
    // call the model, acquire a research lock or reserve a provider slot here.
    const capacity = context.finchBudget.capacity();
    if (!modelConsent || !context.riskClient.configured() || !capacity.ready) {
      return sendJson(res, 503, { errorCode: "FINCH_CAPACITY_UNAVAILABLE", error: "Research capacity unavailable." }, requestId);
    }
    if (capacity.busy) return sendJson(res, 429, { errorCode: "FINCH_BUSY", error: "Another research request is in progress." }, requestId);
    return sendJson(res, 200, { accepted: true }, requestId);
  }
  const operation = async () => {
    if (modelConsent) {
      if (modelRequired && !(typeof context.riskClient?.configured === "function" && context.riskClient.configured())) {
        return { error: true, status: 503, message: "DeepSeek API 未配置或不可用；当前请求要求必须走模型编排。" };
      }
      const controller = new AbortController();
      const abortOnClose = () => controller.abort();
      res.once("close", abortOnClose);
      try {
        const invoke = () => context.riskAgent.askRisk({ prompt: parsed.prompt, modelConsent: true, sessionId, signal: controller.signal });
        const result = await withTimeout(
          context.finchBudget ? context.finchBudget.runInvocation(invoke) : invoke(),
          singleTurnMode ? Math.min(context.security.invocationTimeoutMs, 90_000) : Math.max(context.security.invocationTimeoutMs, 60_000),
          "INVOCATION_TIMEOUT"
        );
        if (modelRequired && (result.modelUsed !== true || !result.model)) {
          return { error: true, status: 503, message: "DeepSeek 模型调用没有发生，请求被拒绝；没有回退到确定性路径。" };
        }
        return { error: false, data: projectAgentResponse(result) };
      } catch (error) {
        controller.abort();
        if (modelRequired) {
          if (error?.code === "FINCH_BUSY") return { error: true, status: 429, code: "FINCH_BUSY", message: "Another research request is in progress. Please retry later." };
          if (error?.code === "FINCH_CAPACITY_UNAVAILABLE") return { error: true, status: 503, code: "FINCH_CAPACITY_UNAVAILABLE", message: "Research capacity is unavailable; please retry after service restoration." };
          return {
            error: true,
            status: error?.code === "INVOCATION_TIMEOUT" ? 504 : 502,
            message: singleTurnMode ? "Model research failed or timed out." : "DeepSeek 模型调用失败：" + String(error?.message || error)
          };
        }
        return {
          error: false,
          data: projectAgentResponse({
            ok: false,
            answer: error?.code === "INVOCATION_TIMEOUT"
              ? "模型编排超时，没有返回回答。可以关掉模型编排后走确定性路径。"
              : "模型编排失败：" + String(error?.message || error)
          })
        };
      } finally {
        res.removeListener("close", abortOnClose);
      }
    }
    // 未同意模型：先走确定性意图路由，公开财务 / what-if / 回放 / 校准；未命中再回退 chat guidance。
    let routed = null;
    const contextCompany = sessionId ? context.finchContext.getCompany(sessionId) : null;
    try {
      routed = await withTimeout(
        routeFinchIntent(parsed.prompt, {
          draft: sessionId ? context.chatPipeline.getCaseDraft(sessionId) : null,
          tools: context.riskTools,
          research: context.research,
          company: contextCompany,
          publicDemo,
          sessionId
        }),
        Math.max(context.security.invocationTimeoutMs, 120_000),
        "INVOCATION_TIMEOUT"
      );
    } catch (error) {
      if (error?.code === "INVOCATION_TIMEOUT") {
        return {
          error: false,
          data: projectChatResponse({
            status: "tool-result",
            answer: "这个研究请求超过了当前对话的超时预算，没有返回统计结果。请缩小范围，或改用研究契约异步执行。"
          })
        };
      }
      routed = null;
    }
    if (routed?.company && sessionId) context.finchContext.setCompany(sessionId, routed.company);
    if (routed?.draft && sessionId) {
      // 公开数据发现只负责补缺失字段；用户已提交的字段优先，scope 变更时不合并。
      try {
        const current = context.cases.get(sessionId);
        const merged = current ? mergeCaseDraft(routed.draft, current.draft) : routed.draft;
        context.cases.save(sessionId, current?.revision ?? 0, merged);
      } catch { /* 输入仍可返回；持久化失败不编造评估 */ }
    }
    if (routed) return { error: false, data: projectChatResponse(routed) };
    const chat = await withTimeout(
      context.chatPipeline.buildChatPayload({ prompt: parsed.prompt, ...(sessionId ? { sessionId } : {}) }, requestId),
      context.security.invocationTimeoutMs, "INVOCATION_TIMEOUT"
    );
    if (chat.status !== 200) {
      return { error: true, status: chat.status, message: chat.body?.error?.message || "Request failed." };
    }
    return { error: false, data: projectChatResponse(chat.body) };
  };
  const key = idempotencyKey(req);
  const result = key
    ? await context.idempotency.execute("finch-chat-v1:" + key, finchRequestFingerprint(body), operation)
    : { value: await operation(), replayed: false };
  if (key) res.setHeader("Idempotency-Replayed", String(result.replayed));
  const outcome = result.value;
  if (outcome.error) {
    return sendJson(res, outcome.status, { errorCode: outcome.code || "CHAT_FAILED", error: outcome.message }, requestId,
      { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
  }
  const output = {
    ok: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION,
    requestId, timestamp: new Date().toISOString(), data: outcome.data
  };
  if (!validateFinchChatOutput(output).valid) {
    return sendJson(res, 502, {
      errorCode: "CHAT_OUTPUT_INVALID", error: "Finch chat response did not match its published schema."
    }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
  }
  const text = JSON.stringify(output);
  if (Buffer.byteLength(text) > FINCH_RESPONSE_MAX_BYTES) {
    return sendJson(res, 502, {
      errorCode: "RESPONSE_TOO_LARGE", error: "Finch chat response exceeds the contract size limit."
    }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
  }
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"
  });
  res.end(text);
  return output;
}

async function serveAssessment(req, res, requestId, context, { publicApi = false } = {}) {
  const canonical = publicApi || isFinchContractRequest(req);
  const response = await withTimeout(handleV03Assessment(req, requestId, context), context.security.invocationTimeoutMs);
  if (response.replayed != null) res.setHeader("Idempotency-Replayed", String(response.replayed));
  return sendJson(res, response.status, response.body, response.requestId || requestId, {
    canonical,
    apiVersion: publicApi ? PUBLIC_API_VERSION : undefined,
    canonicalData: response.body,
    timestamp: response.timestamp,
    schemaVersion: response.schemaVersion ?? (canonical ? RULE_VERSION_V021 : undefined),
    maxBytes: FINCH_RESPONSE_MAX_BYTES,
    meta: canonical && !response.schemaVersion && response.status === 200 ? responseMeta(response.body) : undefined
  });
}

function validateAgentBody(body, chatPipeline) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { valid: false, errors: [{ path: "/", keyword: "type", message: "Request body must be a JSON object." }] };
  }
  const errors = [];
  for (const key of Object.keys(body)) {
    if (!["prompt", "sessionId", "modelConsent"].includes(key)) {
      errors.push({ path: `/${key}`, keyword: "additionalProperties", message: "must NOT have additional properties" });
    }
  }
  const chatCheck = chatPipeline.validateChatRequest({
    prompt: body.prompt,
    ...(body.sessionId !== undefined ? { sessionId: body.sessionId } : {})
  });
  if (!chatCheck.valid) errors.push(...chatCheck.errors);
  if (body.modelConsent !== undefined && typeof body.modelConsent !== "boolean") {
    errors.push({ path: "/modelConsent", keyword: "type", message: "must be boolean" });
  }
  if (errors.length) return { valid: false, errors };
  return { valid: true, prompt: chatCheck.prompt, sessionId: chatCheck.sessionId, modelConsent: body.modelConsent === true };
}

function agentCanonical() {
  return { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: PRODUCT_VERSION_V03, maxBytes: FINCH_RESPONSE_MAX_BYTES };
}

async function runAgentRequest(res, parsed, context) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once("close", abort);
  try {
    return await withTimeout(
      context.gateway.ask(parsed, { principal: context.principal, signal: controller.signal }),
      context.security.invocationTimeoutMs, "INVOCATION_TIMEOUT"
    );
  } finally {
    res.off("close", abort);
    abort();
  }
}

async function serveAgentAsk(req, res, requestId, context) {
  const body = await readJson(req);
  const parsed = validateAgentBody(body, context.chatPipeline);
  if (!parsed.valid) {
    return sendJson(res, 400, { errorCode: "INVALID_INPUT", error: "Request does not match the FlowCredit agent input schema.", errorDetails: parsed.errors }, requestId, agentCanonical());
  }
  const key = idempotencyKey(req);
  const operation = () => runAgentRequest(res, parsed, context);
  const stored = key
    ? await context.idempotency.execute(`gateway:${context.principal || "legacy-single-tenant"}:${key}`, finchRequestFingerprint(body), operation)
    : { value: await operation(), replayed: false };
  if (key) res.setHeader("Idempotency-Replayed", String(stored.replayed));
  const result = stored.value;
  return sendJson(res, result.ok === false && !result.assessmentTask ? 400 : 200, result, requestId, agentCanonical());
}

async function serveAgentAskStream(req, res, requestId, context) {  const body = await readJson(req);
  const parsed = validateAgentBody(body, context.chatPipeline);
  if (!parsed.valid) {
    return sendJson(res, 400, { errorCode: "INVALID_INPUT", error: "Request does not match the FlowCredit agent input schema.", errorDetails: parsed.errors }, requestId, agentCanonical());
  }
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store",
    "Connection": "keep-alive", "X-Accel-Buffering": "no"
  });
  let ended = false;
  const writeEvent = payload => {
    if (ended) return;
    try { res.write(`data: ${JSON.stringify(payload)}\n\n`); }
    catch { ended = true; }
  };
  // 心跳：SEC 面板等长工具调用期间可能十几秒没有事件，避免中间层把空闲 SSE 断开。
  const heartbeat = setInterval(() => {
    if (ended) return;
    try { res.write(": ping\n\n"); }
    catch { ended = true; }
  }, 10_000);
  heartbeat.unref?.();
  try {
    await withTimeout(
      context.gateway.stream({
        prompt: parsed.prompt, modelConsent: parsed.modelConsent, sessionId: parsed.sessionId
      }, { principal: context.principal, onEvent: event => writeEvent(event), signal: controller.signal }),
      context.security.invocationTimeoutMs, "INVOCATION_TIMEOUT"
    );
  } catch (error) {
    controller.abort();
    writeEvent({
      type: "done",
      result: {
        ok: false, harnessStatus: "unavailable",
        code: error.code === "INVOCATION_TIMEOUT" ? "INVOCATION_TIMEOUT" : "STREAM_ERROR",
        answer: "", toolCalls: [], steps: 0, citations: [], usage: null,
        assessmentTask: { caseId: parsed.sessionId ?? null, status: "failed" },
        sessionId: parsed.sessionId ?? null, agentVersion: "risk-agent/v0.1.0", model: null,
        note: "流式请求失败：" + String(error?.message || error)
      }
    });
  }
  clearInterval(heartbeat);
  ended = true;
  res.end();
  return null;
}

async function serveStatic(req, res) {
  const url = new URL(req.url, "http://localhost");
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return false; }
  const requested = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const candidate = resolve(SITE_ROOT, normalize(requested));
  if (candidate !== SITE_ROOT && !candidate.startsWith(`${SITE_ROOT}${sep}`)) return false;
  try {
    const info = await stat(candidate);
    if (!info.isFile()) return false;
    res.writeHead(200, {
      "Content-Type": MIME[extname(candidate).toLowerCase()] || "application/octet-stream",
      "Content-Length": info.size, "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'"
    });
    if (req.method === "HEAD") res.end(); else createReadStream(candidate).pipe(res);
    return true;
  } catch { return false; }
}

async function route(req, res, requestId, context = {}) {
  const url = new URL(req.url, "http://localhost");
  if (req.method === "POST" && url.pathname === GATEWAY_PATH) {
    return serveAgentAsk(req, res, requestId, context);
  }
  if (req.method === "POST" && url.pathname === GATEWAY_PATH + "/history") {
    const body = await readJson(req);
    const limits = { sessionId: 80, company: 120, question: 2000 };
    const valid = body && typeof body === "object" && !Array.isArray(body) &&
      Object.keys(body).every(key => Object.hasOwn(limits, key)) &&
      Object.entries(limits).every(([key, max]) => typeof body[key] === "string" && body[key].length > 0 && body[key].length <= max);
    if (!valid) {
      return sendJson(res, 400, { errorCode: "INVALID_INPUT", error: "sessionId, company and question are required." }, requestId, agentCanonical());
    }
    const record = context.gateway.getHistory(body, context.principal || "legacy-single-tenant");
    return sendJson(res, record ? 200 : 404, record || { errorCode: "NOT_FOUND", error: "Research history not found." }, requestId, agentCanonical());
  }
  if (req.method === "GET" && url.pathname === GATEWAY_PATH + "/schema") {
    return sendJson(res, 200, {
      version: GATEWAY_VERSION,
      input: {
        type: "object", required: ["prompt"], additionalProperties: false,
        properties: {
          prompt: { type: "string", minLength: 1, maxLength: INTAKE_SCHEMA_V03.maxTextLength },
          modelConsent: { type: "boolean", default: false },
          sessionId: { type: "string", maxLength: 80 }
        }
      },
      historyInput: {
        type: "object", required: ["sessionId", "company", "question"], additionalProperties: false,
        properties: { sessionId: { type: "string", maxLength: 80 }, company: { type: "string", maxLength: 120 }, question: { type: "string", maxLength: 2000 } }
      }
    }, requestId, agentCanonical());
  }
  if (req.method === "GET" && url.pathname === GATEWAY_PATH) {
    return sendJson(res, 405, { errorCode: "METHOD_NOT_ALLOWED", error: "Use POST /api/v1/gateway.", allow: ["POST"] }, requestId, agentCanonical());
  }
  if (req.method === "GET" && url.pathname === "/health") {
    const harness = context.finchReleaseOnly ? {
      configured: context.riskClient.configured(), ready: context.riskClient.configured() && context.finchBudget.available(),
      model: context.riskClient.model, profile: "finch-only", provider: "openai-compatible", error: null
    } : await brain.status();
    return sendJson(res, 200, {
      status: "ok", service: "flowcredit-agent", version: "0.4.3", release: RELEASE_VERSION, schemaVersion: PRODUCT_VERSION_V03, riskEngine: RULE_VERSION_V021, intakeSchema: PRODUCT_VERSION_V03,
      model: context.finchReleaseOnly ? context.riskClient.model : MODEL, modelProvider: "openai-compatible", productVersions: { v03: PRODUCT_VERSION_V03 },
      llm: { enabled: harness.configured, available: harness.ready }, harness
    }, requestId);
  }
  if (req.method === "GET" && url.pathname === "/ready") {
    const harness = context.finchReleaseOnly ? {
      configured: context.riskClient.configured(), ready: context.riskClient.configured() && context.finchBudget.available()
    } : await brain.status();
    if (context.finchReleaseOnly) res.setHeader("X-FlowCredit-Admission", "20261231.1");
    const operational = context.finchBudget?.capacity().operating === true;
    const ready = !operational || (harness.ready && !context.finchBudget.capacity().busy);
    return sendJson(res, ready ? 200 : 503, { status: ready ? "ready" : "unavailable", service: "flowcredit-agent", release: RELEASE_VERSION, schemaVersion: PRODUCT_VERSION_V03, riskEngine: RULE_VERSION_V021, intakeSchema: PRODUCT_VERSION_V03, llm: { enabled: harness.configured, available: harness.ready }, deterministicAssessmentAvailable: !context.finchReleaseOnly }, requestId);
  }
  if (req.method === "GET" && url.pathname === "/api/v1") {
    return sendJson(res, 200, {
      service: "FlowCredit Risk Intelligence API", release: RELEASE_VERSION, apiVersion: PUBLIC_API_VERSION,
      intakeVersion: PRODUCT_VERSION_V03, riskEngineVersion: RULE_VERSION_V021,
      endpoints: { assess: PUBLIC_ASSESS_PATH, chat: PUBLIC_CHAT_PATH, finch: FINCH_CHAT_PATH, gateway: GATEWAY_PATH, gatewaySchema: GATEWAY_PATH + "/schema", research: RESEARCH_PATH, researchSchema: RESEARCH_PATH + "/schema", agentAsk: AGENT_ASK_PATH, agentStream: AGENT_STREAM_PATH, workflows: WORKFLOWS_PATH, schema: PUBLIC_SCHEMA_PATH, health: "/health", ready: "/ready" }
    }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: RULE_VERSION_V021 });
  }
  if (req.method === "GET" && url.pathname === WORKFLOWS_PATH) {
    return sendJson(res, 200, {
      version: WORKFLOW_VERSION,
      workflows: listWorkflows()
    }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: WORKFLOW_VERSION });
  }
  const workflowMatch = /^\/api\/v1\/workflows\/([a-z0-9-]+)$/.exec(url.pathname);
  if (req.method === "POST" && workflowMatch) {
    const body = await readJson(req);
    const result = await runWorkflow(workflowMatch[1], body, { tools: context.riskTools, research: context.research });
    const status = result.ok ? 200 : (result.status || (result.code === "WORKFLOW_NOT_FOUND" ? 404 : result.code === "INVALID_INPUT" ? 400 : 502));
    const payload = result.ok ? result : {
      ...result,
      errorCode: result.code || "WORKFLOW_FAILED",
      error: result.message || "Workflow failed."
    };
    return sendJson(res, status, payload, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: WORKFLOW_VERSION });
  }
  if (req.method === "GET" && url.pathname === PUBLIC_SCHEMA_PATH) {
    const { inputSchema, outputSchema } = finchSchemas();
    return sendJson(res, 200, {
      apiVersion: PUBLIC_API_VERSION, release: RELEASE_VERSION,
      engine: RULE_VERSION_V021, intake: PRODUCT_VERSION_V03,
      schemas: { input: inputSchema, output: outputSchema }
    }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: RULE_VERSION_V021, maxBytes: FINCH_RESPONSE_MAX_BYTES });
  }
  if (req.method === "GET" && url.pathname === "/fc/ai/v0.3/config") {
    const harness = await brain.status();
    return sendJson(res, 200, {
      ok: true, enabled: true, productVersion: PRODUCT_VERSION_V03, ruleVersion: RULE_VERSION_V021,
      model: MODEL, harnessReady: harness.ready, deterministicByDefault: true,
      deterministicStatus: "ready", extractionStatus: harness.ready ? "available" : harness.configured ? "unavailable" : "unconfigured",
      authenticationRequired: context.security?.authEnabled === true,
      publicApi: { version: PUBLIC_API_VERSION, invocationPath: PUBLIC_ASSESS_PATH, canonicalPayload: "data" },
      finchContract: { version: FINCH_CONTRACT_VERSION, invocationPath: PUBLIC_ASSESS_PATH, compatibilityPath: "/fc/ai/v0.3/assess", canonicalPayload: "data", responseMaxBytes: FINCH_RESPONSE_MAX_BYTES, invocationTimeoutMs: context.security?.invocationTimeoutMs },
      privacy: { browserDrafts: true, rawFilesUploaded: false, modelConsentRequired: true }
    }, requestId);
  }
  if (req.method === "GET" && url.pathname === "/fc/ai/v0.3/schema") {
    return sendJson(res, 200, INTAKE_SCHEMA_V03, requestId);
  }
  if (req.method === "GET" && url.pathname === FINCH_CHAT_PAGE_PATH) {
    // Finch composer 同构页：与 POST /api/v1/finch 同源，不经过代理。
    try {
      const html = readFileSync(FINCH_CHAT_HTML_PATH);
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"
      });
      res.end(html);
      return null;
    } catch {
      return sendJson(res, 503, { ok: false, errorCode: "FINCH_CHAT_PAGE_NOT_INSTALLED", error: "Finch chat page is not installed." }, requestId, agentCanonical());
    }
  }
  if (req.method === "GET" && url.pathname === CHAT_PAGE_PATH) {
    // Legacy /chat called protected APIs without authentication, so it was unusable under
    // AUTH_ENABLED=true. Keep the path as a compatibility redirect to the unified chat;
    // the old asset remains in console/ for reference, not as a second UX.
    res.writeHead(302, { Location: "/", "Cache-Control": "no-store" });
    res.end();
    return null;
  }
  if (req.method === "POST" && url.pathname === FINCH_ASSESS_PATH) {
    // 浏览器同源直连（/chat 页用）：与 console 代理语义一致 = chatPipeline 确定性回答。
    const body = await readJson(req);
    const chatCheck = context.chatPipeline.validateChatRequest({
      prompt: body.prompt,
      ...(body.sessionId !== undefined ? { sessionId: body.sessionId } : {})
    });
    if (!chatCheck.valid) {
      return sendJson(res, 400, { errorCode: "INVALID_INPUT", error: "Request does not match the FlowCredit chat input schema.", errorDetails: chatCheck.errors }, requestId, agentCanonical());
    }
    const result = await withTimeout(
      context.chatPipeline.buildChatPayload({ prompt: chatCheck.prompt, ...(chatCheck.sessionId ? { sessionId: chatCheck.sessionId } : {}) }, requestId),
      context.security.invocationTimeoutMs, "INVOCATION_TIMEOUT"
    );
    return sendJson(res, result.status, result.body, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: PRODUCT_VERSION_V03, maxBytes: FINCH_RESPONSE_MAX_BYTES, meta: responseMeta(result.body) });
  }
  if (req.method === "POST" && url.pathname === FINCH_AGENT_PATH) {
    // 浏览器同源直连：agent 循环（modelConsent 门禁与降级语义同 /api/v1/agent/ask）。
    const body = await readJson(req);
    const parsed = validateAgentBody(body, context.chatPipeline);
    if (!parsed.valid) {
      return sendJson(res, 400, { errorCode: "INVALID_INPUT", error: "Request does not match the FlowCredit agent input schema.", errorDetails: parsed.errors }, requestId, agentCanonical());
    }
    const result = await runAgentRequest(res, parsed, context);
    return sendJson(res, result.ok === false && !result.assessmentTask ? 400 : 200, result, requestId, agentCanonical());
  }
  if (req.method === "GET" && url.pathname === RESEARCH_PATH + "/schema") {
    return sendJson(res, 200, { invocationPath: RESEARCH_PATH, schemas: researchSchemas() },
      requestId, { ...agentCanonical(), schemaVersion: "flowcredit.research-schema/v1" });
  }
  if (req.method === "GET" && url.pathname === FINCH_CHAT_SCHEMA_PATH) {
    return sendJson(res, 200, {
      invocationPath: FINCH_CHAT_PATH, promptMaxChars: FINCH_CHAT_MAX_CHARS,
      schemas: finchChatSchemas()
    }, requestId, { ...agentCanonical(), schemaVersion: "flowcredit.finch-chat-schema/v1" });
  }
  if (req.method === "POST" && url.pathname === FINCH_CHAT_STREAM_PATH) {
    return serveFinchChatStream(req, res, requestId, context);
  }
  if (req.method === "POST" && url.pathname === FINCH_DEMO_PATH) {
    if (!context.publicDemoEnabled) {
      return sendJson(res, 404, { errorCode: "NOT_FOUND", error: "Public demo is disabled." }, requestId, { canonical: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: FINCH_CHAT_VERSION });
    }
    return serveFinchChat(req, res, requestId, context, { publicDemo: true });
  }
  if (req.method === "POST" && url.pathname === FINCH_CHAT_PATH) {
    return serveFinchChat(req, res, requestId, context);
  }
  if (req.method === "POST" && url.pathname === FINCH_CHAT_PATH + "/preflight" &&
      context.finchReleaseOnly && context.finchBudget?.capacity().operating) {
    return serveFinchChat(req, res, requestId, context, { preflight: true });
  }
  if (req.method === "GET" && url.pathname.startsWith(RESEARCH_PATH + "/")) {
    const id = url.pathname.slice((RESEARCH_PATH + "/").length);
    if (!/^(?:chat-)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return sendJson(res, 400, { error: "Invalid research ID." }, requestId, agentCanonical());
    }
    // A principal token may only read research records in its own namespace. The legacy
    // shared Bearer keeps the single-tenant behaviour, but it is never accepted as proof
    // that the caller owns an ID that was created by another principal.
    const principal = context.principal || "legacy-single-tenant";
    if (principal !== "legacy-single-tenant" && !context.researchOwnership.owns(principal, id)) {
      return sendJson(res, 404, { error: "Research history not found." }, requestId, agentCanonical());
    }
    const history = context.researchHistory.get(id);
    return history ? sendJson(res, 200, history, requestId, { ...agentCanonical(), maxBytes: 1024 * 1024 })
      : sendJson(res, 404, { error: "Research history not found." }, requestId, agentCanonical());
  }
  if (req.method === "POST" && url.pathname === RESEARCH_PATH) {
    const principal = context.principal || "legacy-single-tenant";
    const body = await readJson(req);
    if (principal !== "legacy-single-tenant" && typeof body?.researchId === "string" &&
        !context.researchOwnership.owns(principal, body.researchId)) {
      return sendJson(res, 404, { error: "Research history not found." }, requestId, agentCanonical());
    }
    return serveResearch(req, res, requestId, { ...context, preParsedBody: body });
  }
  if (req.method === "POST" && url.pathname === PUBLIC_CHAT_PATH) {
    return serveChat(req, res, requestId, context);
  }
  if (req.method === "POST" && url.pathname === PUBLIC_ASSESS_PATH) {
    return serveAssessment(req, res, requestId, context, { publicApi: true });
  }
  if (req.method === "POST" && url.pathname === AGENT_ASK_PATH) {
    return serveAgentAsk(req, res, requestId, context);
  }
  if (req.method === "POST" && url.pathname === AGENT_STREAM_PATH) {
    return serveAgentAskStream(req, res, requestId, context);
  }
  if (req.method === "POST" && url.pathname === "/fc/ai/v0.3/import/csv") {
    const body = await readJson(req);
    if (typeof body.csv !== "string" || !body.csv.trim()) return sendJson(res, 400, { ok: false, code: "CSV_REQUIRED", error: "csv (text) is required" }, requestId);
    if (typeof body.label !== "string" || !body.label.trim()) return sendJson(res, 400, { ok: false, code: "LABEL_REQUIRED", error: "label is required" }, requestId);
    const imported = buildMonthlyDraftFromCsv(body.csv, {
      label: body.label.trim(),
      subjectId: typeof body.subjectId === "string" ? body.subjectId : undefined,
      verifiedAt: new Date().toISOString(), // server clock island：导入时间即 attestation 时间
      reference: `import:${requestId}`
    });
    if (!imported.ok) return sendJson(res, 400, { ok: false, code: "CSV_IMPORT_INVALID", error: "CSV import failed validation", errors: imported.errors }, requestId);
    return sendJson(res, 200, {
      ok: true, productVersion: PRODUCT_VERSION_V03, ruleVersion: RULE_VERSION_V021,
      draft: imported.draft, digest: imported.digest, warnings: imported.warnings,
      evidenceStatus: summarizeEvidenceStatus(imported.draft.evidence, { connectors })
    }, requestId);
  }
  if (req.method === "POST" && url.pathname === "/fc/ai/v0.3/assess") {
    return serveAssessment(req, res, requestId, context);
  }
  if ((req.method === "GET" || req.method === "HEAD") && await serveStatic(req, res)) return null;
  return sendJson(res, 404, { error: "not found" }, requestId);
}

/** 显式研究标签文件：{version, events:[{ticker, periodEnd, label}]}；缺失 → null，非法 → 抛错。 */
function loadResearchLabelsFile(env) {
  const path = env?.FC_RESEARCH_LABELS_FILE;
  if (!path) return null;
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  if (!parsed || !Array.isArray(parsed.events)) throw new Error("FC_RESEARCH_LABELS_FILE must contain {version, events:[]}");
  const labels = {};
  for (const event of parsed.events) {
    if (!event?.ticker || !event?.periodEnd || !Number.isFinite(Number(event.label))) {
      throw new Error("research label events need ticker, periodEnd and a numeric label");
    }
    labels[`${String(event.ticker).toUpperCase()}|${event.periodEnd}`] = Number(event.label);
  }
  return Object.keys(labels).length ? labels : null;
}

/** 预测账本：默认 agent/research/predictions.json，FC_PREDICTIONS_FILE 可覆盖；缺失 → null，非法 → 抛错。 */
function predictionLedgerForServer(env) {
  return loadPredictionLedgerFile(env?.FC_PREDICTIONS_FILE || DEFAULT_PREDICTIONS_FILE);
}

/** 信用事件库：默认 agent/research/credit-events.json，FC_CREDIT_EVENTS_FILE 可覆盖；缺失 → null，非法 → 抛错。 */
function creditEventsForServer(env) {
  return loadCreditEventsFile(env?.FC_CREDIT_EVENTS_FILE || DEFAULT_CREDIT_EVENTS_FILE);
}

/** 治理事件 overlay：默认 agent/research/governance-events.json，FC_GOVERNANCE_EVENTS_FILE 可覆盖；缺失 → null，非法 → 抛错。 */
function governanceEventsForServer(env) {
  const loaded = loadGovernanceEventsFile(env?.FC_GOVERNANCE_EVENTS_FILE || DEFAULT_GOVERNANCE_EVENTS_FILE);
  return loaded ? loaded.events : null;
}

/** 算力知识图谱：默认 agent/knowledge/compute-graph.json，FC_COMPUTE_GRAPH_FILE 可覆盖；缺失 → null，非法 → 抛错。 */
function computeGraphForServer(env) {
  return loadComputeGraphFile(env?.FC_COMPUTE_GRAPH_FILE || DEFAULT_COMPUTE_GRAPH_FILE);
}

function positiveEnvInt(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function createFlowCreditServer(options = {}) {
  const env = options.env || process.env;
  const security = securityConfig(env);
  const finchTextConsentEnabled = /^(1|true|yes|on)$/i.test(String(env.FC_FINCH_TEXT_CONSENT_ENABLED || ""));
  if (finchTextConsentEnabled && !security.authEnabled) {
    throw new Error("FC_FINCH_TEXT_CONSENT_ENABLED requires AUTH_ENABLED=true");
  }
  const finchReleaseOnly = /^(1|true|yes|on)$/i.test(String(env.FC_FINCH_RELEASE_ONLY || ""));
  if (finchReleaseOnly && (!security.authEnabled ||
      env.FC_AGENT_MODEL !== FINCH_PROVIDER_MODEL || env.DEEPSEEK_BASE_URL !== "https://api.deepseek.com" ||
      options.riskAgentClient || options.riskAssistant || options.assessmentRunner)) {
    throw new Error("Finch-only release requires authentication and the bounded DeepSeek client");
  }
  const finchBudget = finchReleaseOnly ? createFinchBudgetTransport(env, options.finchModelTransport) : null;
  const limiter = new FixedWindowRateLimiter({ windowMs: security.rateLimitWindowMs, maxRequests: security.rateLimitMaxRequests, now: options.now || Date.now });
  // 公开演示默认只在非 production 开启；生产必须显式 PUBLIC_DEMO_ENABLED=true。
  const publicDemoEnabled = env.PUBLIC_DEMO_ENABLED == null
    ? String(env.NODE_ENV || "") !== "production"
    : /^(1|true|yes|on)$/i.test(String(env.PUBLIC_DEMO_ENABLED));
  const demoLimiter = new FixedWindowRateLimiter({
    windowMs: positiveEnvInt(env.PUBLIC_DEMO_WINDOW_MS, 60_000),
    maxRequests: positiveEnvInt(env.PUBLIC_DEMO_MAX_REQUESTS, 20),
    now: options.now || Date.now
  });
  const demoDailyLimiter = new FixedWindowRateLimiter({
    windowMs: 24 * 60 * 60 * 1000,
    maxRequests: positiveEnvInt(env.PUBLIC_DEMO_DAILY_MAX, 200),
    now: options.now || Date.now
  });
  const idempotency = options.idempotencyStore || new IdempotencyStore({ ttlMs: security.idempotencyTtlMs, maxEntries: security.idempotencyMaxEntries, now: options.now || Date.now });
  const assessmentService = createAssessmentService({
    brain: finchReleaseOnly ? new HarnessBrain({ apiKey: "" }) : brain, connectors, sessions, invocationTimeoutMs: security.invocationTimeoutMs,
    assessmentRunner: options.assessmentRunner
  });
  const cases = createAssessmentCases({ directory: (options.env || process.env).FC_ASSESSMENT_CASE_DIR || null });
  const finchContext = options.finchContext || createFinchContext({
    ...(options.now ? { now: options.now } : {})
  });
  const chatPipeline = createChatPipeline({
    cases, invocationTimeoutMs: security.invocationTimeoutMs,
    assess: (body, requestId) => assessmentService.assess(body, requestId)
  });
  const secEdgar = options.secEdgarConnector || createSecEdgarConnector({
    transport: options.secTransport,
    userAgent: options.secUserAgent,
    ...(options.now ? { now: options.now } : {})
  });
  const priceFeed = options.priceFeed || createPriceFeed({
    transport: options.priceTransport,
    ...(options.now ? { now: options.now } : {})
  });
  const filings = options.filingsConnector || createSecFilingsConnector({
    transport: options.filingsTransport || options.secTransport,
    userAgent: options.secUserAgent,
    ...(options.now ? { now: options.now } : {})
  });
  const hkex = options.hkexConnector || createHkexConnector({
    transport: options.hkexTransport,
    ...(options.now ? { now: options.now } : {})
  });
  // 显式标签文件（可选）：{version, events:[{ticker, periodEnd, label}]}；键 = TICKER|periodEnd。
  // 文件缺失 → null（走市场代理标签）；存在但非法 → 启动即失败（fail-fast）。
  const researchLabels = options.researchLabels ?? loadResearchLabelsFile(options.env || process.env);
  const predictionLedger = options.predictionLedger ?? predictionLedgerForServer(options.env || process.env);
  const creditEvents = options.creditEvents ?? creditEventsForServer(options.env || process.env);
  const governanceEvents = options.governanceEvents ?? governanceEventsForServer(options.env || process.env);
  const computeGraph = options.computeGraph ?? computeGraphForServer(options.env || process.env);
  const research = options.researchService || createResearchService({
    secEdgar,
    priceFeed,
    ...(researchLabels ? { explicitLabels: researchLabels, labelsSource: "explicit-file" } : {}),
    ...(creditEvents ? { creditEvents } : {}),
    ...(options.now ? { now: options.now } : {})
  });
  const riskClient = finchReleaseOnly ? createRiskClient({ env, apiKey: env.DEEPSEEK_API_KEY || "",
    model: FINCH_PROVIDER_MODEL, baseUrl: "https://api.deepseek.com", maxTokens: 2000,
    transport: finchBudget.request }) : options.riskAgentClient || createRiskClient({ env: options.env || process.env });
  const researchHistory = createResearchHistory({ directory: (options.env || process.env).FC_RESEARCH_HISTORY_DIR || null });
  const researchOwnership = createResearchOwnership();
  // Raw submitted ledgers for evidence reuse, keyed by principal+session. Process-local,
  // same boundary as sessions; a restart simply asks the user for the ledger again.
  const sessionLedgers = new Map();
  // The tool service owns only the runtime-scoped research identity. It binds the SEC
  // lookup and reuses the published /api/v1/research history/version semantics.
  async function runAgentBusinessResearch(input, { signal, sessionId, principal = "legacy-single-tenant" } = {}) {
    if (!sessionId) {
      return runBusinessResearch({ ...input, researchId: undefined, expectedRevision: undefined, modelConsent: false }, { signal });
    }
    const researchId = principalResearchId(principal, sessionId, input.company, input.question);
    const output = await runBusinessResearch({
      ...input,
      researchId,
      expectedRevision: researchHistory.get(researchId)?.revision ?? 0,
      modelConsent: false
    }, { signal });
    researchOwnership.record(principal, researchId);
    return output;
  }
  const baseRiskTools = createRiskToolRegistry({ connectors, secEdgar, filings, hkex, priceFeed, research, predictionLedger, computeGraph, governanceEvents });
  let riskTools;
  riskTools = baseRiskTools.extend([
    createOperatingResearchTool({
      ledgerStore: sessionLedgers,
      studyBusinessQuestion: runAgentBusinessResearch,
      validateResearchRequest,
      researchSchemas
    }),
    {
      name: "run_quant_research",
      description: "Run the frozen quantitative research workflow as one atomic, read-only tool: panel, factor IC, scoring draft, replay and calibration. Use when the user asks for factor research, calibration or model validation. Returns the same workflow result and caveats; it does not write engine weights or claim predictive validity.",
      parameters: {
        type: "object",
        properties: {
          periods: { type: "integer", minimum: 4, maximum: 24, default: 24 }
        },
        additionalProperties: false
      },
      async execute(args, context = {}) {
        context.signal?.throwIfAborted();
        return runQuantResearch(args, { tools: riskTools, signal: context.signal });
      }
    }
  ]);
  const economicKnowledgeEnabled = /^(1|true|yes|on)$/i.test(String((options.env || process.env).FC_ECONOMIC_KNOWLEDGE || ""));
  const riskAgent = options.riskAssistant || createRiskAssistant({
    cases,
    ...(economicKnowledgeEnabled ? { knowledgePack: prompt => formatEconomicKnowledge(prompt) } : {}),
    client: riskClient,
    registry: riskTools,
    audit: options.riskAudit || createRiskAuditLogger(),
    deterministicChat: ({ prompt, sessionId, requestId, signal }) =>
      chatPipeline.buildChatPayload({ prompt, ...(sessionId ? { sessionId } : {}) }, requestId, { signal }),
    deterministicRouter: ({ prompt, sessionId, signal, principal }) => routeFinchIntent(prompt, {
      draft: sessionId ? chatPipeline.getCaseDraft(sessionId) : null,
      tools: riskTools,
      research,
      company: sessionId ? finchContext.getCompany(sessionId) : null,
      publicDemo: false,
      sessionId,
      principal
    })
  });
  async function runBusinessResearch(input, { signal } = {}) {
    signal?.throwIfAborted();
    const deadline = Date.now() + security.invocationTimeoutMs - 50;
    const previous = input.researchId ? researchHistory.get(input.researchId) : null;
    if (input.researchId && (previous?.revision ?? 0) !== input.expectedRevision) {
      const error = new Error("研究记录已更新，请重新载入最新记录。");
      error.code = "RESEARCH_REVISION_CONFLICT";
      throw error;
    }
    const last = previous?.history.at(-1);
    if (last && (last.company !== input.company || last.question !== input.question || input.period < last.period)) {
      const error = new Error("同一研究需沿用公司与经营问题，并按时间顺序提交报告期。请为其他问题新建研究。");
      error.code = "RESEARCH_SCOPE_CONFLICT";
      throw error;
    }
    const data = await studyBusinessQuestion(input, {
      lookupPublicCompany: query => secEdgar.lookupPublicCompany(query), researchClient: riskClient
    });
    if (!input.researchId) return data;
    signal?.throwIfAborted();
    if (Date.now() >= deadline) {
      const error = new Error("Research invocation timed out before saving.");
      error.code = "INVOCATION_TIMEOUT";
      throw error;
    }
    const snapshot = JSON.parse(JSON.stringify(data));
    const saved = researchHistory.preview(input.researchId, input.expectedRevision, snapshot);
    const changes = saved.comparison.map(change => {
      const hypothesis = data.hypotheses?.find(item => item.id === change.id);
      const labels = { supported: "材料支持", weakened: "材料削弱", unknown: "待验证", unresolved: "待验证" };
      return "- " + (hypothesis?.label ?? change.id) + "（" + (labels[change.previousStatus] ?? "首次记录") +
        " → " + (labels[change.currentStatus] ?? "本期未覆盖") + "）" + (hypothesis?.reason ?? "");
    });
    const previousInvoices = last?.operatingLedgers?.collections?.rows;
    const currentInvoices = data.operatingLedgers?.collections?.rows;
    const cohort = previousInvoices?.map(previous => {
      const current = currentInvoices?.find(row => row.id === previous.id);
      const comparable = current && ["customer", "issuedOn", "dueOn", "amountCents"].every(key => current[key] === previous[key]) &&
        current.receivedCents >= previous.receivedCents;
      return { invoiceId: previous.id, comparable: Boolean(comparable),
        previousOutstandingCents: previous.outstandingCents,
        currentOutstandingCents: comparable ? current.outstandingCents : null,
        additionalReceivedCents: comparable ? current.receivedCents - previous.receivedCents : null };
    });
    const cohortMessage = cohort?.map(row => "- 账单 " + row.invoiceId + (row.comparable
      ? "，追加回款 " + row.additionalReceivedCents + " 美分，未收余额 " + row.currentOutstandingCents + " 美分。"
      : "，本期缺少可比记录，仍待补证。")).join("\n");
    const response = { ...data, researchId: input.researchId, revision: saved.revision, comparison: saved.comparison,
      ...(cohort ? { cohortComparison: cohort } : {}),
      answer: data.answer + (last ? "\n\n**与上次研究对照**\n" +
        (changes.length ? changes.join("\n") : "解释的支持状态保持一致。请结合本期数字和待补材料复核。") +
        (cohortMessage ? "\n\n**上次账单的后续结果**\n" + cohortMessage : "") : "\n\n已保存本次判断与待验证条件。") };
    const validOutput = validateFinchResearchOutput({
      ok: true, apiVersion: PUBLIC_API_VERSION, schemaVersion: RESEARCH_VERSION,
      requestId: "fc-0000000000000000", timestamp: new Date().toISOString(), data: JSON.parse(JSON.stringify(response))
    });
    if (!validOutput.valid) {
      const error = new Error("Research output failed validation before saving.");
      error.code = "RESEARCH_OUTPUT_INVALID";
      throw error;
    }
    // Reserve space for the canonical envelope before making a new revision visible.
    if (Buffer.byteLength(JSON.stringify(response)) > FINCH_RESPONSE_MAX_BYTES - 4096) {
      const error = new Error("研究结果过大，请缩小本次账簿范围后重试。本次未保存新版本。");
      error.code = "RESEARCH_RESPONSE_TOO_LARGE";
      throw error;
    }
    if (Date.now() >= deadline) {
      const error = new Error("Research invocation timed out before saving.");
      error.code = "INVOCATION_TIMEOUT";
      throw error;
    }
    signal?.throwIfAborted();
    researchHistory.append(input.researchId, input.expectedRevision, snapshot);
    return response;

  }
  const gateway = createUnifiedGateway({ agent: riskAgent, history: researchHistory });
  const gatewayIdentity = createGatewayIdentity(options.env || process.env);
  const context = { security, idempotency, assessmentRunner: options.assessmentRunner, assessmentService, chatPipeline, riskAgent,
    riskClient, riskTools, research, finchContext, cases, gateway, gatewayIdentity, researchOwnership, principal: "legacy-single-tenant",
    publicDemoEnabled, demoLimiter, demoDailyLimiter, finchTextConsentEnabled, finchReleaseOnly, finchBudget,
    studyBusinessQuestion: runBusinessResearch, researchHistory };
  const server = createServer(async (req, res) => {
    const requestId = `fc-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const started = Date.now();
    const run = new RunRecord({ runId: requestId, product: "credit", kind: "http", createdAtMs: started })
      .transition("running", { atMs: started, productStatus: "STARTED" });
    let output;
    let status = 200;
    let errorClass;
    try {
      const url = new URL(req.url, "http://localhost");
      const contractHeader = String(req.headers[FINCH_CONTRACT_HEADER] || "");
      const contractMode = isFinchContractRequest(req);
      const publicMode = isPublicAssessRequest(req);
      const chatMode = isPublicChatRequest(req) || new URL(req.url, "http://localhost").pathname.startsWith(RESEARCH_PATH);
      const agentMode = url.pathname.startsWith(GATEWAY_PATH) || url.pathname === AGENT_ASK_PATH || url.pathname === AGENT_STREAM_PATH
        || url.pathname === FINCH_AGENT_PATH;
      const canonicalOptions = { canonical: contractMode || publicMode || chatMode || agentMode, apiVersion: publicMode || chatMode || agentMode ? PUBLIC_API_VERSION : undefined, schemaVersion: contractMode || publicMode ? RULE_VERSION_V021 : chatMode || agentMode ? PRODUCT_VERSION_V03 : undefined };
      const gatewayRoute = url.pathname === GATEWAY_PATH || url.pathname === GATEWAY_PATH + "/history";
      const principal = gatewayIdentity(req);
      // A principal token may authenticate the research surface; ownership is enforced per
      // record inside the handler, so a principal still cannot read another principal's id.
      const principalRoute = gatewayRoute || /^\/api\/v1\/research(?:\/[0-9a-f-]+)?$/i.test(url.pathname)
        || [AGENT_ASK_PATH, AGENT_STREAM_PATH, FINCH_AGENT_PATH].includes(url.pathname);
      const requestContext = { ...context, principal: principal || "legacy-single-tenant" };
      const publicDemo = req.method === "POST" && url.pathname === FINCH_DEMO_PATH;
      if (finchReleaseOnly && !((req.method === "GET" && ["/health", "/ready", FINCH_CHAT_SCHEMA_PATH].includes(url.pathname)) ||
          (req.method === "POST" && (url.pathname === FINCH_CHAT_PATH ||
            (url.pathname === FINCH_CHAT_PATH + "/preflight" && finchBudget.capacity().operating))))) {
        output = sendJson(res, 404, { errorCode: "NOT_FOUND", error: "Endpoint unavailable in Finch-only release." }, requestId, canonicalOptions);
      } else if (publicDemo) {
        if (!context.publicDemoEnabled) {
          output = sendJson(res, 404, { errorCode: "NOT_FOUND", error: "Public demo is disabled." }, requestId, canonicalOptions);
        } else {
          const rate = context.demoLimiter.consume(clientKey(req, security));
          const daily = context.demoDailyLimiter.consume(clientKey(req, security));
          res.setHeader("X-FlowCredit-Demo", "true");
          res.setHeader("RateLimit-Limit", String(rate.limit));
          res.setHeader("RateLimit-Remaining", String(Math.min(rate.remaining, daily.remaining)));
          res.setHeader("RateLimit-Reset", new Date(Math.min(rate.resetAt, daily.resetAt)).toISOString());
          if (!rate.allowed || !daily.allowed) {
            res.setHeader("Retry-After", String(Math.max(rate.retryAfterSeconds, daily.retryAfterSeconds)));
            output = sendJson(res, 429, { errorCode: "RATE_LIMIT_EXCEEDED", error: "Public demo rate limit exceeded." }, requestId, canonicalOptions);
          } else if (!acceptsJson(req)) {
            output = sendJson(res, 415, { errorCode: "UNSUPPORTED_MEDIA_TYPE", error: "Content-Type must be application/json." }, requestId, canonicalOptions);
          } else output = await route(req, res, requestId, context);
        }
      } else if (gatewayRoute && security.authEnabled && !principal) {
        output = sendJson(res, 403, { errorCode: "GATEWAY_PRINCIPAL_REQUIRED", error: "A dedicated gateway principal credential is required." }, requestId, canonicalOptions);
      } else if (isProtectedApi(req.method, url.pathname)) {
        const rate = limiter.consume(clientKey(req, security));
        res.setHeader("RateLimit-Limit", String(rate.limit));
        res.setHeader("RateLimit-Remaining", String(rate.remaining));
        res.setHeader("RateLimit-Reset", new Date(rate.resetAt).toISOString());
        if (!rate.allowed) {
          res.setHeader("Retry-After", String(rate.retryAfterSeconds));
          output = sendJson(res, 429, { errorCode: "RATE_LIMIT_EXCEEDED", error: "Too many requests." }, requestId, canonicalOptions);
        } else if (!(principal && principalRoute) && !bearerAuthorized(req.headers.authorization, security)) {
          res.setHeader("WWW-Authenticate", 'Bearer realm="flowcredit-agent"');
          output = sendJson(res, 401, { errorCode: "UNAUTHORIZED", error: "A valid Bearer token is required." }, requestId, canonicalOptions);
        } else if (req.method === "POST" && !acceptsJson(req)) {
          output = sendJson(res, 415, { errorCode: "UNSUPPORTED_MEDIA_TYPE", error: "Content-Type must be application/json." }, requestId, canonicalOptions);
        } else if (url.pathname === "/fc/ai/v0.3/assess" && contractHeader && contractHeader !== FINCH_CONTRACT_VERSION) {
          output = sendJson(res, 400, { errorCode: "UNSUPPORTED_CONTRACT_VERSION", error: "Unsupported FlowCredit Finch contract version." }, requestId);
        } else output = await route(req, res, requestId, requestContext);
      } else output = await route(req, res, requestId, requestContext);
    }
    catch (error) {
      errorClass = error.code || error.name;
      const catchUrl = new URL(req.url, "http://localhost");
      const contractMode = isFinchContractRequest(req);
      const publicMode = isPublicAssessRequest(req);
      const chatMode = isPublicChatRequest(req) || new URL(req.url, "http://localhost").pathname.startsWith(RESEARCH_PATH);
      const agentMode = catchUrl.pathname === AGENT_ASK_PATH || catchUrl.pathname === AGENT_STREAM_PATH
        || catchUrl.pathname === FINCH_AGENT_PATH;
      status = error.code === "BODY_TOO_LARGE" ? 413
        : ["IDEMPOTENCY_CONFLICT", "RESEARCH_REVISION_CONFLICT", "RESEARCH_SCOPE_CONFLICT", "RESEARCH_HISTORY_FULL", "RESEARCH_RESPONSE_TOO_LARGE"].includes(error.code) ? 409
          : error.code === "HARNESS_BUSY" ? 429
            : error.code === "INVOCATION_TIMEOUT" || /timeout/i.test(error.message) ? 504
              : ["INVALID_JSON", "INVALID_IDEMPOTENCY_KEY"].includes(error.code) ? 400 : publicMode || chatMode || agentMode ? 500 : 502;
      const code = String(error.code ?? "").startsWith("RESEARCH_") ? error.code : error.code === "BODY_TOO_LARGE" ? "PAYLOAD_TOO_LARGE"
        : error.code === "INVALID_JSON" ? "INVALID_JSON"
          : error.code === "IDEMPOTENCY_CONFLICT" ? "IDEMPOTENCY_CONFLICT"
            : error.code === "INVALID_IDEMPOTENCY_KEY" ? "INVALID_IDEMPOTENCY_KEY"
              : error.code === "INVOCATION_TIMEOUT" ? "INVOCATION_TIMEOUT"
                : status === 504 ? "UPSTREAM_TIMEOUT" : status === 429 ? "SERVICE_BUSY" : status === 500 ? "INTERNAL_ERROR" : "UPSTREAM_UNAVAILABLE";
      const message = status === 500 ? "Internal server error."
        : status === 502 ? "Model service unavailable."
        : error.code === "INVOCATION_TIMEOUT" ? "Assessment invocation timed out."
          : status === 504 ? "Model service timed out." : error.message;
      output = sendJson(res, status, { errorCode: code, error: message }, requestId, { canonical: contractMode || publicMode || chatMode || agentMode, apiVersion: publicMode || chatMode || agentMode ? PUBLIC_API_VERSION : undefined, schemaVersion: contractMode || publicMode ? RULE_VERSION_V021 : chatMode || agentMode ? PRODUCT_VERSION_V03 : undefined });
    } finally {
      const url = new URL(req.url, "http://localhost");
      status = res.statusCode || status;
      const finishedAt = Date.now();
      const finchRejected = status >= 400 && req.method === "POST" &&
        (url.pathname === FINCH_CHAT_PATH || url.pathname === FINCH_CHAT_PATH + "/preflight");
      if (finchRejected && /^[A-Z][A-Z0-9_]{1,63}$/.test(output?.error?.code ?? "")) {
        errorClass = output.error.code;
      }
      if (finchReleaseOnly && finchRejected) {
        // Railway can correlate a rejection without recording headers, input, or model output.
        const known = ["INVALID_INPUT", "INVALID_JSON", "MODEL_CONSENT_REQUIRED", "FINCH_STATE_UNSUPPORTED",
          "FINCH_SINGLE_TEXT_REQUIRED", "FINCH_QUESTION_REQUIRED", "FINCH_CAPACITY_UNAVAILABLE", "FINCH_BUSY",
          "UNAUTHORIZED", "UNSUPPORTED_MEDIA_TYPE", "PAYLOAD_TOO_LARGE", "RATE_LIMIT_EXCEEDED"];
        console.warn(JSON.stringify({ event: "finch.admission_error", requestId, route: url.pathname,
          status, code: known.includes(errorClass) ? errorClass : "OTHER" }));
      }
      run.transition(status >= 500 || finchRejected ? "failed" : "succeeded", { atMs: finishedAt, productStatus: String(status) });
      logger.write({ run: run.snapshot(), requestId, route: url.pathname, model: MODEL, durationMs: finishedAt - started, status, outputHash: output ? hash(output) : undefined, inputHash: output?.inputFingerprint || output?.data?.inputFingerprint, harnessStatus: output?.harnessStatus || output?.data?.harnessStatus, errorClass });
    }
  });
  // Log appends are queued asynchronously; tests and shutdown await this before cleanup.
  server.drainLogs = () => logger.drain();
  return server;
}

const server = createFlowCreditServer();
if (process.env.NODE_ENV !== "test") {
  const { host, port } = networkConfig();
  server.listen(port, host, () => process.stdout.write(`FlowCredit Agent listening at http://${host}:${port}\n`));
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.closeIdleConnections?.();
    await Promise.all([
      new Promise(resolveClose => server.close(resolveClose)),
      brain.close().catch(() => {})
    ]);
    process.exitCode = 0;
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
