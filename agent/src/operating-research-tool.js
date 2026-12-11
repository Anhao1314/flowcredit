/*
 * operating-research-tool.js — 经营研究工具（隔离切片，供主代理接线）
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 不新增业务结论、不评分、不写权威字段；只把已验证的经营研究请求转交给注入的
 *      studyBusinessQuestion 服务，答案里的数字原样搬运。
 *   2. 不做嵌套模型调用：请求在校验前强制 modelConsent=false；研究工具本身永不触网、
 *      永不选择补证项。模型编排属于外层 agent harness。
 *   3. 模型不能拥有研究身份：modelConsent / researchId / expectedRevision 由 runtime
 *      持有，出现在工具参数里一律拒绝。
 *   4. 首次提交 operatingData 必须原样出现在用户 prompt 中，且 company/period/question
 *      与同一份提交对象匹配；后续同 principal/session 仅可原样复用同 company/period
 *      的账簿（允许新问题）。evidence 必须来自用户 prompt。模型改写、重标或伪造的
 *      记录不能进入确定性计算。
 *   5. 服务不可用返回结构化 BUSINESS_RESEARCH_UNAVAILABLE，不抛错、不降级编造。
 *
 * 历史来源：codex/unified-agent-gateway@2fa59e8 的 risk-tools.js 内联实现；
 * 本文件只做等价的隔离工厂，便于在 e4dc3cb 基线上独立测试和接线。
 */

export const OPERATING_RESEARCH_TOOL_NAME = "study_business_question";
export const OPERATING_RESEARCH_TOOL_VERSION = "flowcredit.operating_research_tool/v0.1";

/** runtime 持有、模型不可传的请求字段。 */
export const OPERATING_RESEARCH_RUNTIME_FIELDS = Object.freeze([
  "modelConsent", "researchId", "expectedRevision"
]);

function assertArgs(args, allowed) {
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new TypeError("tool args must be an object");
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw new TypeError(`unknown tool arg: ${key}`);
  }
}

/** 从用户 prompt 中提取所有可解析的 JSON 对象；不解释指令、不执行文本。 */
function submittedResearchObjects(prompt) {
  const text = String(prompt ?? "");
  const objects = [];
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] !== "{") continue;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let end = start; end < text.length; end += 1) {
      const char = text[end];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
      } else if (char === '"') quoted = true;
      else if (char === "{") depth += 1;
      else if (char === "}" && --depth === 0) {
        try { objects.push(JSON.parse(text.slice(start, end + 1))); } catch { /* prose is not data */ }
        break;
      }
    }
  }
  return objects;
}

function canonicalData(value) {
  if (Array.isArray(value)) return value.map(canonicalData);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalData(value[key])]));
  }
  return value;
}

function sameData(a, b) {
  return JSON.stringify(canonicalData(a)) === JSON.stringify(canonicalData(b));
}

/** 复用公开研究输入 schema，但移除 runtime 持有的字段，避免模型看到可填写入口。 */
function buildRequestSchema(researchSchemas) {
  if (typeof researchSchemas !== "function") throw new TypeError("researchSchemas must be a function");
  const schemas = researchSchemas();
  const inputSchema = schemas?.inputSchema;
  if (!inputSchema || typeof inputSchema !== "object" || Array.isArray(inputSchema)) {
    throw new TypeError("researchSchemas().inputSchema must be an object");
  }
  const requestSchema = structuredClone(inputSchema);
  delete requestSchema.$schema;
  delete requestSchema.$id;
  if (!requestSchema.properties || typeof requestSchema.properties !== "object" || Array.isArray(requestSchema.properties)) {
    throw new TypeError("research input schema must define properties");
  }
  for (const field of OPERATING_RESEARCH_RUNTIME_FIELDS) delete requestSchema.properties[field];
  if (Array.isArray(requestSchema.required)) {
    requestSchema.required = requestSchema.required.filter(field => !OPERATING_RESEARCH_RUNTIME_FIELDS.includes(field));
  }
  return requestSchema;
}

/**
 * 创建经营研究工具定义。
 *
 * deps:
 *   studyBusinessQuestion   async (validatedInput, context) => result；服务不可用时可为 null
 *   validateResearchRequest 已发布的 business-research 校验器
 *   researchSchemas         finch-research-contract 的 schema 提供器
 *
 * execute(args, context):
 *   args    { request }；request 为公开研究输入（不含 runtime 字段）
 *   context { prompt, sessionId?, signal? }；prompt 是用户原文，用于 grounding
 */
export function createOperatingResearchTool({
  ledgerStore = null,
  studyBusinessQuestion = null,
  validateResearchRequest,
  researchSchemas
} = {}) {
  if (typeof validateResearchRequest !== "function") {
    throw new TypeError("validateResearchRequest must be a function");
  }
  const requestSchema = buildRequestSchema(researchSchemas);

  return Object.freeze({
    name: OPERATING_RESEARCH_TOOL_NAME,
    version: OPERATING_RESEARCH_TOOL_VERSION,
    capability: "operating-research",
    description: "Investigate an AI business operating question with evidence and deterministic revenue, collections and capacity ledgers. Use for revenue quality, cash collection, procurement commitments and competing operating hypotheses. Supply only user-provided or sourced data; never invent ledger rows, dates or evidence. Monetary ledger values are integer USD cents. The runtime owns research identity and revision; never pass modelConsent, researchId or expectedRevision. No nested model calls are made.",
    parameters: {
      type: "object",
      properties: {
        request: {
          ...requestSchema,
          description: "Public operating-research input: company, period, question, optional evidence and operatingData. operatingData and evidence must be copied from the user message; missing inputs must be requested, never invented."
        }
      },
      required: ["request"],
      additionalProperties: false
    },
    async execute(args, context = {}) {
      assertArgs(args, ["request"]);
      const request = args.request;
      if (!request || typeof request !== "object" || Array.isArray(request)) {
        throw new TypeError("request must be an object");
      }
      if (OPERATING_RESEARCH_RUNTIME_FIELDS.some(field => Object.hasOwn(request, field))) {
        throw new TypeError("model consent and research identity are owned by the runtime");
      }

      // Evidence reuse: a ledger submitted earlier in this session is legitimate only if the
      // runtime recorded it for this principal. The model may reference it by value, but it
      // cannot invent a ledger the user never sent, nor reuse another principal's.
      const submitted = submittedResearchObjects(context.prompt);
      // Session evidence is scoped to the runtime's principal and session.
      const ledgerKey = ledgerStore && context.sessionId
        ? JSON.stringify([context.principal || "legacy-single-tenant", context.sessionId]) : null;
      const priorLedger = ledgerKey ? ledgerStore.get(ledgerKey) ?? null : null;
      const priorDataMatches = Boolean(request.operatingData && priorLedger && sameData(priorLedger.operatingData, request.operatingData));
      // A current, explicitly scoped submission outranks cached data. Conflicting
      // submissions have no unambiguous latest version; do not let the model choose.
      const currentScope = submitted.filter(value => Object.hasOwn(value, "operatingData") &&
        value.company === request.company && value.period === request.period);
      if (request.operatingData && currentScope.length) {
        const currentData = currentScope[0].operatingData;
        if (currentScope.some(value => !sameData(value.operatingData, currentData))) {
          return { ok: false, code: "AMBIGUOUS_OPERATING_DATA", message: "Multiple different ledgers were submitted for this company and period. Supply one intended version." };
        }
        if (!sameData(request.operatingData, currentData)) {
          const stale = priorDataMatches && priorLedger.company === request.company && priorLedger.period === request.period;
          return { ok: false, code: stale ? "STALE_OPERATING_DATA" : "UNGROUNDED_OPERATING_DATA", message: "Use the operatingData submitted in the current message for this company and period, not an earlier cached or model-modified version." };
        }
      }
      const reusedLedger = !currentScope.length && priorDataMatches && priorLedger.company === request.company && priorLedger.period === request.period;
      if (request.operatingData && !priorDataMatches && !submitted.some(value => sameData(value.operatingData, request.operatingData))) {
        return {
          ok: false, code: "UNGROUNDED_OPERATING_DATA",
          message: "Supply the operatingData JSON in the user message; model-created or changed ledger rows cannot be treated as submitted records. Only the most recently accepted ledger is cached per session; resubmit when switching back."
        };
      }
      if (request.operatingData && !reusedLedger && !submitted.some(value =>
        sameData(value.operatingData, request.operatingData) &&
        ["company", "period", "question"].every(key => value[key] === request[key])
      )) {
        return {
          ok: false, code: "UNGROUNDED_RESEARCH_SCOPE",
          message: "Include company, period and question alongside operatingData in the submitted JSON; model-relabelled ledgers cannot be attributed to another company or research scope. Only the most recently accepted ledger is cached per session; resubmit when switching back."
        };
      }
      if (request.evidence &&
        !String(context.prompt ?? "").includes(request.evidence) &&
        !submitted.some(value => value.evidence === request.evidence)) {
        return {
          ok: false, code: "UNGROUNDED_EVIDENCE",
          message: "Evidence must quote material supplied in the user message. Use public-data tools separately for public filings."
        };
      }

      const checked = validateResearchRequest({ ...request, modelConsent: false });
      if (!checked?.ok) {
        return { ok: false, code: "INVALID_RESEARCH_INPUT", errors: checked?.errors ?? [] };
      }
      context.signal?.throwIfAborted();
      if (typeof studyBusinessQuestion !== "function") {
        return {
          ok: false, code: "BUSINESS_RESEARCH_UNAVAILABLE",
          message: "Business research service is not configured."
        };
      }
      const output = await studyBusinessQuestion(checked.input, context);
      // Store the original data and its authorized subject/period together; never
      // let a later question or delimiter collision change evidence ownership.
      if (ledgerKey && request.operatingData) ledgerStore.set(ledgerKey, structuredClone({
        company: request.company, period: request.period, operatingData: request.operatingData
      }));
      return output;
    }
  });
}
