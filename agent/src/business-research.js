/*
 * Research intake captures a business question and scopes supporting facts.
 * It does not infer causality, generate risk grades, or verify user-supplied material.
 */

import { validateFinchResearchInput } from "./finch-research-contract.js";
import { cashHypotheses } from "./cash-hypotheses.js";
import { operatingHypotheses } from "./operating-hypotheses.js";
import { withTimeout } from "../core/http-util.js";
import { revenueBridge } from "./revenue-bridge.js";
import { collectionBridge } from "./collection-bridge.js";
import { capacityBridge } from "./capacity-bridge.js";

export const RESEARCH_PATH = "/api/v1/research";
export const RESEARCH_VERSION = "flowcredit.business-research/v0.1";
const PERIOD = /^\d{4}(?:-(?:0[1-9]|1[0-2]|Q[1-4]))?$/i;
const EXACT_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LIMITS = { company: 120, period: 10, question: 2000, evidence: 8000 };

const BRIDGES = { revenue: revenueBridge, collections: collectionBridge, capacity: capacityBridge };

function isDate(value) {
  if (typeof value !== "string" || !EXACT_DATE.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function calculateOperatingData(data, period, errors) {
  const path = "/operatingData";
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    errors.push({ path, message: "Operating data must be an object." });
    return;
  }
  const keys = Object.keys(BRIDGES).filter(key => Object.hasOwn(data, key));
  const allowed = new Set(["currency", "periodEnd", "previousPeriodEnd", ...Object.keys(BRIDGES)]);
  for (const key of Object.keys(data)) {
    if (!allowed.has(key)) errors.push({ path: path + "/" + key, message: "Unsupported field." });
  }
  if (data.currency !== "USD") errors.push({ path: path + "/currency", message: "Use USD, with money expressed as integer cents." });
  if (!isDate(data.periodEnd) || data.periodEnd !== period) {
    errors.push({ path: path + "/periodEnd", message: "Use the exact YYYY-MM-DD report period in both fields." });
  }
  if (keys.includes("revenue") && (!isDate(data.previousPeriodEnd) || data.previousPeriodEnd >= data.periodEnd)) {
    errors.push({ path: path + "/previousPeriodEnd", message: "Provide an earlier, comparable reporting period end." });
  }
  if (!keys.length) errors.push({ path, message: "Supply at least one operating ledger." });
  const out = { currency: "USD", periodEnd: data.periodEnd, basis: "submitted-operating-data" };
  if (keys.includes("revenue")) out.previousPeriodEnd = data.previousPeriodEnd;
  for (const key of keys) {
    try {
      if (key === "collections" && data.collections?.asOf !== period) {
        throw new TypeError("Collections asOf must equal the report period end.");
      }
      out[key] = BRIDGES[key](data[key]);
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof RangeError)) throw error;
      errors.push({ path: path + "/" + key, message: error.message });
    }
  }
  return out;
}

function amount(cents) {
  const value = BigInt(cents);
  const absolute = value < 0n ? -value : value;
  return (value < 0n ? "−" : "") + "USD " + (absolute / 100n).toLocaleString("en-US") + "." +
    String(absolute % 100n).padStart(2, "0");
}

function operatingSummary(ledgers) {
  const lines = [];
  const { revenue, collections, capacity } = ledgers;
  if (revenue) lines.push("**可计费收入**（" + ledgers.previousPeriodEnd + " → " + ledgers.periodEnd + "）变化 " + amount(revenue.changeCents) +
    "，其中同客户同单位的用量贡献 " + amount(revenue.volumeEffectCents) + "、单价贡献 " +
    amount(revenue.priceEffectCents) + "、新增或流失客户与计价组合贡献 " + amount(revenue.customerMixEffectCents) + "。");
  if (collections) lines.push("**到期账单回款** 截至 " + collections.asOf + "，到期本金 " + amount(collections.dueInvoiceCents) +
    "，对应已收 " + amount(collections.collectedOnDueInvoicesCents) + "，超过到期日的未收 " + amount(collections.overdueCents) +
    "，当日到期的未收 " + amount(collections.currentDueCents) + "，未到期的未收 " + amount(collections.unmaturedCents) + "。");
  if (capacity) lines.push("**算力采购承诺** 已签需求 " + capacity.signedDemandHours + " 小时，付款日 " + capacity.paymentDueOn +
    "，可交付的已签需求 " + capacity.deliverableSignedDemandHours + " 小时。按提交的价格与变动成本，该情景净贡献为 " + amount(capacity.signedDemandNetCents) +
    "。覆盖固定承诺需要 " + (capacity.breakEvenHours == null ? "正的单位贡献" : capacity.breakEvenHours + " 小时" +
    (capacity.breakEvenFeasible ? "" : "（超过可用容量）")) + "。");
  return lines.join("\n\n");
}

export function validateResearchRequest(body) {
  const schema = validateFinchResearchInput(body);
  if (!schema.valid) return { ok: false, errors: schema.errors.map(error => ({
    path: error.instancePath || "/", message: error.message
  })) };
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, errors: [{ path: "/", message: "Research input must be an object." }] };
  }
  const input = {};
  const errors = [];
  for (const field of Object.keys(body)) {
    if (!Object.hasOwn(LIMITS, field) && !["operatingData", "modelConsent", "researchId", "expectedRevision"].includes(field)) errors.push({ path: "/" + field, message: "Unsupported field." });
  }
  for (const [field, limit] of Object.entries(LIMITS)) {
    const value = body[field];
    if (value === undefined && field === "evidence") continue;
    if (typeof value !== "string" || !value.trim() || value.length > limit) {
      errors.push({ path: "/" + field, message: "Expected a non-empty string of at most " + limit + " characters." });
    } else input[field] = value.trim();
  }
  if (input.period && !PERIOD.test(input.period) && !isDate(input.period)) {
    errors.push({ path: "/period", message: "Use YYYY-MM-DD, YYYY-MM, YYYY-Q1 through YYYY-Q4, or YYYY." });
  }
  if (Object.hasOwn(body, "operatingData")) input.operatingLedgers = calculateOperatingData(body.operatingData, input.period, errors);
  if (Object.hasOwn(body, "modelConsent") && typeof body.modelConsent !== "boolean") {
    errors.push({ path: "/modelConsent", message: "Expected a boolean." });
  }
  input.modelConsent = body.modelConsent === true;
  if (body.researchId !== undefined || body.expectedRevision !== undefined) {
    if (typeof body.researchId !== "string" || !/^(?:chat-)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.researchId)) {
      errors.push({ path: "/researchId", message: "Use a random version-4 UUID." });
    }
    if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0) {
      errors.push({ path: "/expectedRevision", message: "Provide the revision returned by the previous research turn, or 0 for a new study." });
    }
    if (!isDate(input.period)) errors.push({ path: "/period", message: "Tracked research requires an exact YYYY-MM-DD report date." });
    input.researchId = body.researchId;
    input.expectedRevision = body.expectedRevision;
  }
  if (errors.length) return { ok: false, errors };
  input.period = input.period.toUpperCase();
  return { ok: true, input };
}

function factsForPeriod(facts, period) {
  const [year, segment] = period.split("-");
  return facts.filter(fact => {
    if (EXACT_DATE.test(period)) return fact.periodEnd === period;
    if (!fact.periodEnd?.startsWith(year + "-")) return false;
    if (!segment) return fact.form === "10-K";
    if (fact.form !== "10-Q") return false;
    const month = Number(fact.periodEnd.slice(5, 7));
    return segment.startsWith("Q") ? Math.ceil(month / 3) === Number(segment[1]) : month === Number(segment);
  });
}

function researchPrompts(question) {
  if (/回款|现金|账期|收款|cash|collection|receivab|payment/i.test(question)) {
    return {
      topic: "cash",
      alternativeExplanation: "现金变化可能来自新账单尚未到期、到期后收款变慢，或算力采购预付款。现有材料需要区分这几种解释。",
      decisionChangingFact: "同一批已到期账单的到期日、实际收款日和金额，以及对应期间的 GPU 合同预付款。"
    };
  }
  if (/长约|承诺|利用率|合同|commitment|capacity|utilization|contract/i.test(question)) {
    return {
      topic: "capacity",
      alternativeExplanation: "新增算力可能由已签需求覆盖，也可能先带来固定付款压力。区分这两种情况需要需求与采购两边的合同。",
      decisionChangingFact: "同一期间已签客户需求、最低采购量、合同单价及付款日。"
    };
  }
  if (/token|用量|增长|revenue|growth|usage/i.test(question)) {
    return {
      topic: "revenue",
      alternativeExplanation: "收入变化可能来自可计费用量、实际单价或客户结构的变化。",
      decisionChangingFact: "两个可比期间按客户和计价单位汇总的用量、折扣与账单净额。"
    };
  }
  return {
    alternativeExplanation: "先区分经营活动实际变化和报告期间、统计口径或主体范围变化。",
    decisionChangingFact: "能直接支持或推翻问题中经营假设的同期原始记录，以及一个可比期间。"
  };
}

async function chooseEvidence(question, hypotheses, client) {
  const unresolved = hypotheses.filter(item => ["unknown", "unresolved"].includes(item.status));
  const candidates = unresolved.length ? unresolved : hypotheses;
  if (!candidates.length) return null;
  const fallback = { id: candidates[0].id, request: candidates[0].nextEvidence, selectedBy: "deterministic" };
  if (candidates.length < 2 || !client?.configured()) return fallback;
  try {
    const { message } = await withTimeout(client.chat({ messages: [
      { role: "system", content: "Choose the single next evidence request that best distinguishes the competing operating hypotheses. Return only a listed candidate ID. Never produce a conclusion, number, or tool call." },
      { role: "user", content: JSON.stringify({ question, candidates: candidates.map(({ id, label, nextEvidence }) => ({ id, label, nextEvidence })) }) }
    ] }), 2500);
    const chosen = candidates.find(item => item.id === message?.content?.trim());
    if (chosen) return { id: chosen.id, request: chosen.nextEvidence, selectedBy: "model" };
  } catch {
    // A timed-out or unavailable provider leaves the deterministic choice intact.
  }
  return fallback;
}

export async function studyBusinessQuestion(input, { lookupPublicCompany, researchClient } = {}) {
  const { company, period, question, evidence: submittedEvidence, operatingLedgers } = input;
  const { topic, ...prompts } = researchPrompts(question);
  const hypotheses = topic === "cash" ? cashHypotheses(operatingLedgers)
    : topic ? operatingHypotheses(topic, operatingLedgers ?? {}) : [];
  const nextEvidence = await chooseEvidence(question, hypotheses, input.modelConsent ? researchClient : null);
  if (nextEvidence) prompts.decisionChangingFact = nextEvidence.request;
  let lookup = null;
  try {
    if (lookupPublicCompany) lookup = await lookupPublicCompany({ query: company });
  } catch {
    // The source can be unavailable or the company can be outside its coverage.
  }
  const scopedFacts = lookup?.ok && Array.isArray(lookup.facts)
    ? factsForPeriod(lookup.facts, period).slice(0, 12) : [];
  const evidence = scopedFacts.map(fact => ({
    field: fact.field, label: fact.label, value: fact.value, unit: fact.unit,
    periodEnd: fact.periodEnd, filed: fact.filed, form: fact.form, sourceUrl: fact.sourceUrl
  }));
  const assessment = operatingLedgers
    ? "已按提交的经营记录完成下列计算。记录归属与覆盖范围仍需核对，账单回款也只覆盖本次提交的账单。"
    : evidence.length
    ? "已取得报告期末落在指定范围内的集团披露事实。它们提供经营背景，仍缺少可以区分不同解释的业务记录。"
    : "目前未取得与公司和期间匹配的公开财务事实，经营解释仍待补证。";
  const evidenceSummary = evidence.map(fact =>
    "- " + (fact.label || fact.field) + " " + fact.value + " " + fact.unit + "（期末 " + fact.periodEnd + "，申报 " + (fact.filed || "未知") + "）"
  );
  const answer = [
    "**当前判断**\n" + assessment,
    evidenceSummary.length ? "**可用证据**\n" + evidenceSummary.join("\n") : "**可用证据**\n暂无匹配的公开事实。",
    submittedEvidence ? "已收到用户提供的材料，独立核验仍待完成。" : "",
    operatingLedgers ? operatingSummary(operatingLedgers) : "",
    hypotheses.length ? "**经营解释与待验证条件**\n" + hypotheses.map(item =>
      "- " + item.label + "（" + ({ supported: "现有材料支持", weakened: "现有材料削弱" }[item.status] || "待验证") + "）" + item.reason
    ).join("\n") : "**其他解释**\n" + prompts.alternativeExplanation,
    "**会改变判断的材料**\n" + prompts.decisionChangingFact
  ].filter(Boolean).join("\n\n");
  return { company, period, question, status: operatingLedgers ? "partial-analysis" : "needs-evidence", answer, assessment, evidence,
    ...(operatingLedgers ? { operatingLedgers } : {}),
    ...(hypotheses.length ? { hypotheses, nextEvidence } : {}),
    ...(submittedEvidence ? { submittedEvidenceStatus: "declared" } : {}), ...prompts };
}
