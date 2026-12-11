/*
 * agent/src/evidence-profile.js — 结论级证据索引与核验
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 不把“调用过工具”当成“结论被证据支持”；只接受可追溯的载荷/事实/计算。
 *   2. 不替模型做经济解释，也不把启发式核验冒充语义证明；无法机械验证的
 *      结论必须标为解释/假设/未核实。
 *   3. 不在核验失败时编造、插值或补全数据；未核实数字只能标记/遮蔽。
 *   4. 不执行任意代码、不联网、不读环境变量、不写文件；纯函数。
 */

import { evaluateExpression, equationsMatch } from "./calculation.js";

export const EVIDENCE_PROFILE_VERSION = "flowcredit.evidence_profile/v0.1.0";

export const EVIDENCE_TYPES = Object.freeze({
  USER_PROVIDED: "USER_PROVIDED",
  PUBLIC_DOCUMENTED: "PUBLIC_DOCUMENTED",
  TOOL_OBSERVED: "TOOL_OBSERVED",
  COMPUTED: "COMPUTED",
  MODEL_INTERPRETATION: "MODEL_INTERPRETATION",
  HYPOTHESIS: "HYPOTHESIS",
  UNKNOWN: "UNKNOWN"
});

const TYPE_LABELS = Object.freeze({
  USER_PROVIDED: "用户提供",
  PUBLIC_DOCUMENTED: "公开文件",
  TOOL_OBSERVED: "工具观测",
  COMPUTED: "确定性计算",
  MODEL_INTERPRETATION: "模型解释",
  HYPOTHESIS: "研究假设",
  UNKNOWN: "未知/未核实"
});

const GENERIC_PROPER = new Set([
  "AI", "GPU", "CPU", "API", "SEC", "CEO", "CFO", "COO", "IPO", "LLM", "TAI", "CCI", "PD", "USD",
  "CNY", "HKD", "EUR", "RMB", "US", "HK", "Q1", "Q2", "Q3", "Q4", "FY", "THE", "THIS", "WHAT",
  "HOW", "WHY", "WHEN", "WHERE", "WHICH", "REVENUE", "PROFIT", "CASH", "DEBT", "INCOME", "TOKEN",
  "PUE", "SLA", "ARPU", "FCF", "OCF", "EBITDA", "CAPEX", "OPEX", "ROI", "ROE", "EPS", "MRR", "ARR",
  "KPI", "IR", "GAAP", "XBRL", "USD", "GW", "MW", "KW", "KWH", "H100", "A100"
]);

const EXTERNAL_INTENTS = new Set([
  "public-financials", "research", "scoring-model", "replay", "calibration", "predictions", "commitments"
]);

const COMPUTED_TOOLS = new Set([
  "what_if", "assess_prompt", "assess_draft", "calculate", "run_quant_research",
  "build_research_panel", "factor_report", "build_scoring_model", "replay_report", "calibration_report"
]);

const PUBLIC_TOOLS = new Set(["lookup_public_company", "assess_public_company", "query_hkex_filings", "search_filing_texts", "fetch_public_commitments", "query_governance_events", "verify_credit_events"]);

const FINANCIAL_WORDS = /收入|营收|利润|净利|毛利|现金|债务|负债|市值|股价|财报|财务|季报|年报|10-?[QK]|SEC|filing|revenue|profit|income|cash|debt|market\s*cap|public|公开|披露|承诺|治理|repayment|回款|应收|应付/i;
const FETCH_WORDS = /查|查询|获取|最新|当前|现在|披露了什么|filing\s*text|公开数据|fetch|look\s*up/i;
const PERIOD_WORDS = /10-?[QK]|年报|季报|年度|季度|Q[1-4]|FY\s*\d{2,4}|20\d{2}/i;

export function numericTokens(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return (text.match(/-?\d[\d,]*(?:\.\d+)?/g) || []).map(token => token.replace(/,/g, ""));
}

export function scaledVariants(token) {
  const value = Number(token);
  if (!Number.isFinite(value)) return [token];
  const variants = [token];
  for (const scale of [1e4, 1e6, 1e8, 1e9]) {
    const scaled = value / scale;
    if (Number.isFinite(scaled)) variants.push(String(Math.round(scaled * 1000) / 1000));
  }
  return variants;
}

function addToken(target, token, meta) {
  if (!target.has(token)) target.set(token, []);
  const list = target.get(token);
  if (!list.some(item => item.type === meta.type && item.tool === meta.tool && item.source === meta.source)) {
    list.push(meta);
  }
}

function structuredPayload(result) {
  if (!result || typeof result !== "object") return result;
  const { answer, message, note, ...rest } = result;
  return rest;
}

// Mask recognized metadata shapes, not digit counts. Keep offsets so redaction
// can target a financial occurrence without damaging an identical date/ID.
function maskNumericMetadata(value) {
  const blank = match => " ".repeat(match.length);
  return String(value ?? "")
    .replace(/(?<![\d-])\d{10}-\d{2}-\d{6}(?![\d-])/g, blank)
    .replace(/\b10-[QK]\b/gi, blank)
    .replace(/\b(?:19|20)\d{2}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?\b/g, blank)
    .replace(/\b(?:FY|Q[1-4])\s*(?:19|20)\d{2}\b/gi, blank)
    .replace(/\b(?:19|20)\d{2}(?=\s*(?:年|Q[1-4]\b))/gi, blank)
    .replace(/\bQ[1-4]\b/gi, blank)
    .replace(/\b(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b/g, blank);
}

function claimOccurrences(value) {
  return Array.from(maskNumericMetadata(value).matchAll(/-?\d[\d,]*(?:\.\d+)?/g), match => ({
    token: match[0].replace(/,/g, ""), start: match.index, end: match.index + match[0].length
  }));
}

function evidenceTokens(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return claimOccurrences(text).map(item => item.token);
}

function collectNumbers(value, type, tool, target, source = null) {
  for (const token of evidenceTokens(value)) addToken(target, token, { type, tool, source });
}

function collectNulls(value, path, tool, nullFields, nullFacts) {
  if (value === null || value === undefined) {
    if (path) {
      nullFields.add(path);
      nullFacts.push({ field: path, label: path.split(".").at(-1), tool });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectNulls(item, path ? `${path}.${index}` : String(index), tool, nullFields, nullFacts));
    return;
  }
  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      collectNulls(child, path ? `${path}.${key}` : key, tool, nullFields, nullFacts);
    }
  }
}

function substantive(call) {
  const result = call?.result;
  if (!call?.ok || !result || result.ok === false || result.assessed === false) return false;
  if (call.name === "validate_draft") return false;
  return Boolean(
    result.authoritative || result.assessed === true ||
    (call.name === "calculate" && typeof result.expression === "string" && Number.isFinite(Number(result.value))) ||
    (Array.isArray(result.facts) && result.facts.length) ||
    (result.facts && typeof result.facts === "object" && Object.keys(result.facts).length) ||
    (Array.isArray(result.evidence) && result.evidence.length) ||
    (Array.isArray(result.events) && result.events.length) ||
    (result.commitments && typeof result.commitments === "object" && Object.keys(result.commitments).length) ||
    (Array.isArray(result.results) && result.results.length) ||
    (Array.isArray(result.candidates) && result.candidates.length) ||
    (result.concept && typeof result.concept === "object") ||
    (result.overview && typeof result.overview === "object") ||
    (result.draft && typeof result.draft === "object") ||
    (typeof result.TAI === "number" && Number.isFinite(result.TAI))
  );
}

export function classifyToolResult(call) {
  if (!substantive(call)) return null;
  if (COMPUTED_TOOLS.has(call.name)) return EVIDENCE_TYPES.COMPUTED;
  if (PUBLIC_TOOLS.has(call.name)) {
    const facts = Array.isArray(call.result?.facts) ? call.result.facts : [];
    const filing = call.result?.filing || call.result?.commitments;
    return facts.some(fact => fact && (fact.form || fact.filed)) || filing ? EVIDENCE_TYPES.PUBLIC_DOCUMENTED : EVIDENCE_TYPES.TOOL_OBSERVED;
  }
  return EVIDENCE_TYPES.TOOL_OBSERVED;
}

export function companySignal(prompt) {
  const text = String(prompt || "");
  const ticker = (text.match(/\b[A-Z]{2,6}\b/g) || []).some(token => !GENERIC_PROPER.has(token));
  // CamelCase names (CoreWeave, MiniMax) are company signals; a title-case English
  // word such as "Offer" or "Total" is not. Tickers cover NBIS/APLD/CRWV.
  const camel = (text.match(/\b[A-Z][a-z]+[A-Z][A-Za-z0-9&.-]*\b/g) || [])
    .some(token => !GENERIC_PROPER.has(token.toUpperCase()));
  const chinese = /[\u4e00-\u9fff]{2,}(?:公司|集团|控股|科技|智能|云)/.test(text) &&
    !/一家公司|这家公司|该公司|某公司|我们公司|贵公司|公司名称/i.test(text);
  return ticker || camel || chinese;
}

/**
 * External facts must be fetched. A prompt that only supplies its own numbers and
 * asks for arithmetic/interpretation is self-contained; a named company or a request
 * to look up current public filings is not.
 */
export function externalFactSignal(prompt, intent = "unclear") {
  if (EXTERNAL_INTENTS.has(intent)) return true;
  if (["help", "small-talk", "out-of-scope", "facts", "csv", "evidence-pack", "what-if"].includes(intent)) return false;
  const text = String(prompt || "");
  const company = companySignal(text);
  const financial = FINANCIAL_WORDS.test(text);
  const filing = PERIOD_WORDS.test(text);
  if (intent === "knowledge") return (company && financial) || (filing && FETCH_WORDS.test(text));
  return (company && financial) || (filing && FETCH_WORDS.test(text));
}

export function buildEvidenceIndex({ prompt = "", toolCalls = [], intent = "unclear" } = {}) {
  const numbers = new Map();
  const promptNumbers = new Set();
  const numericAtoms = [];
  const facts = [];
  const factValues = [];
  const entities = new Set();
  const periods = new Set();
  const nullFields = new Set();
  const nullFacts = [];
  const sources = [];
  const types = new Set();

  for (const token of evidenceTokens(prompt)) {
    promptNumbers.add(token);
    const occurrence = occurrenceContexts(prompt, token)[0] || null;
    const promptValue = claimValue(token, occurrence);
    numericAtoms.push(Number.isFinite(promptValue.value) ? promptValue.value : Number(token));
    addToken(numbers, token, { type: EVIDENCE_TYPES.USER_PROVIDED, tool: null, source: "prompt" });
  }
  if (promptNumbers.size) types.add(EVIDENCE_TYPES.USER_PROVIDED);

  for (const call of toolCalls || []) {
    const type = classifyToolResult(call);
    if (!type) continue;
    types.add(type);
    sources.push({ type, tool: call.name || null, label: TYPE_LABELS[type] });
    collectNumbers(structuredPayload(call.result), type, call.name || null, numbers);
    numericAtoms.push(...evidenceTokens(structuredPayload(call.result)).map(Number).filter(Number.isFinite));
    const company = call.result?.company;
    if (company?.name) entities.add(String(company.name));
    if (company?.ticker) entities.add(String(company.ticker));
    for (const fact of Array.isArray(call.result?.facts) ? call.result.facts : []) {
      if (!fact || fact.value === null || fact.value === undefined) {
        if (fact?.field) {
          nullFields.add(String(fact.field));
          nullFacts.push({ field: String(fact.field), label: String(fact.label || fact.field), tool: call.name || null });
        }
        continue;
      }
      const factType = fact.form || fact.filed ? EVIDENCE_TYPES.PUBLIC_DOCUMENTED : type;
      const normalized = { ...fact, sourceType: factType, tool: call.name || null };
      facts.push(normalized);
      factValues.push({ value: Number(fact.value), fact: normalized });
      numericAtoms.push(Number(fact.value));
      if (fact.periodEnd) periods.add(String(fact.periodEnd));
      if (fact.form) periods.add(String(fact.form));
      addToken(numbers, String(fact.value), { type: factType, tool: call.name || null, source: fact.field || "fact" });
      if (fact.unit) types.add(EVIDENCE_TYPES.PUBLIC_DOCUMENTED);
    }
    if (call.result?.panelId) entities.add(String(call.result.panelId));
    const payload = structuredPayload(call.result) || {};
    const { facts: _ignoredFacts, ...rest } = payload;
    collectNulls(rest, "", call.name || null, nullFields, nullFacts);
  }

  for (const token of String(prompt || "").match(/20\d{2}(?:[-/]\d{2}(?:[-/]\d{2})?)?|Q[1-4]\s*20\d{2}|20\d{2}\s*Q[1-4]/gi) || []) periods.add(token);

  return {
    version: EVIDENCE_PROFILE_VERSION,
    numbers,
    promptNumbers,
    numericAtoms,
    facts,
    factValues,
    entities,
    periods,
    nullFields,
    nullFacts,
    sources,
    types: [...types],
    externalFact: externalFactSignal(prompt, intent)
  };
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function numberPattern(token) {
  const escaped = escapeRegExp(token);
  if (!/^\d+$/.test(token)) return escaped;
  return `-?${token.split("").join(",?")}`;
}

function redactNumbers(answer, tokens) {
  let text = String(answer || "");
  const selected = new Set(tokens);
  const occurrences = claimOccurrences(text).filter(item => selected.has(item.token));
  for (const { start, end } of occurrences.reverse()) {
    text = text.slice(0, start) + "[未核实]" + text.slice(end);
  }
  return text;
}

function contextAround(answer, token, radius = 60) {
  return occurrenceContexts(answer, token, radius).map(item => item.context);
}

function occurrenceContexts(answer, token, radius = 60) {
  const pattern = numberPattern(token);
  const regex = new RegExp(`(?<![\\d.])${pattern}(?![\\d.])`, "g");
  const contexts = [];
  let match;
  while ((match = regex.exec(answer)) !== null) {
    contexts.push({
      context: answer.slice(Math.max(0, match.index - radius), Math.min(answer.length, match.index + match[0].length + radius)),
      prefix: answer.slice(Math.max(0, match.index - 12), match.index),
      suffix: answer.slice(match.index + match[0].length, Math.min(answer.length, match.index + match[0].length + 12))
    });
    if (contexts.length >= 3) break;
  }
  return contexts;
}

const UNIT_MULTIPLIERS = Object.freeze([
  ["万亿", 1e12], ["十亿", 1e9], ["千万", 1e7], ["百万", 1e6], ["亿", 1e8],
  ["万", 1e4], ["千", 1e3], ["trillion", 1e12], ["billion", 1e9], ["million", 1e6],
  ["thousand", 1e3], ["bn", 1e9], ["mn", 1e6], ["tn", 1e12], ["b", 1e9], ["m", 1e6], ["k", 1e3]
]);

function unitMultiplier(occurrence) {
  const suffix = String(occurrence?.suffix || "").trim().toLowerCase();
  const prefix = String(occurrence?.prefix || "").trim().toLowerCase();
  for (const [unit, multiplier] of UNIT_MULTIPLIERS) {
    const pattern = unit.length > 1 ? new RegExp(`^\\s*${escapeRegExp(unit)}`) : new RegExp(`^\\s*${escapeRegExp(unit)}(?![a-z])`);
    if (pattern.test(suffix)) return { unit, multiplier };
  }
  if (/%/.test(suffix)) return { unit: "%", multiplier: 0.01 };
  for (const [unit, multiplier] of UNIT_MULTIPLIERS) {
    if (unit.length > 1 && prefix.endsWith(unit)) return { unit, multiplier };
  }
  return null;
}

function claimValue(token, occurrence = null) {
  const value = Number(token);
  if (!Number.isFinite(value)) return { value: null, unit: null };
  const unit = unitMultiplier(occurrence);
  return { value: unit ? value * unit.multiplier : value, unit: unit?.unit || null };
}

function factMatches(value, fact) {
  const target = typeof fact === "number" ? fact : Number(fact?.value);
  if (!Number.isFinite(value) || !Number.isFinite(target)) return false;
  const scale = Math.max(Math.abs(target), Math.abs(value), 1);
  return Math.abs(target - value) <= Math.max(scale * 0.02, 0.5);
}

function matchingFacts(token, index, answer = "") {
  const matches = [];
  for (const occurrence of occurrenceContexts(answer, token)) {
    const claim = claimValue(token, occurrence);
    for (const entry of index.factValues || []) {
      if (factMatches(claim.value, entry.fact)) matches.push({ ...entry, claim, occurrence });
    }
  }
  return matches;
}

function isGroundedToken(token, index, answer = "", computedResults = []) {
  if (index.promptNumbers?.has(token) || index.numbers?.has(token)) return true;
  if (computedResults.some(value => equationsMatch(Number(token), value, 1e-8))) return true;
  for (const occurrence of occurrenceContexts(answer, token)) {
    const claim = claimValue(token, occurrence);
    if (claim.unit && (index.numericAtoms || []).some(value => factMatches(claim.value, value))) return true;
  }
  return matchingFacts(token, index, answer).length > 0;
}

function arithmeticResults(answer) {
  const text = String(answer || "").replace(/×/g, "*").replace(/÷/g, "/");
  const pattern = /([0-9][0-9,.\s+\-*/()%]{1,120})=\s*([-+]?\d[\d,]*(?:\.\d+)?)/g;
  const results = [];
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const expression = match[1].trim();
    if (!/[+\-*/]/.test(expression)) continue;
    try {
      const actual = evaluateExpression(expression).value;
      const expected = Number(match[2].replace(/,/g, ""));
      if (equationsMatch(actual, expected, 1e-8)) {
        results.push({ value: expected, operandStart: match.index, operandEnd: match.index + match[1].length });
      }
    } catch { /* not a closed arithmetic expression */ }
  }
  return results;
}

function nullToZeroFindings(answer, nullFacts) {
  const findings = [];
  for (const nullFact of nullFacts || []) {
    const labels = [nullFact.label, nullFact.field].filter(Boolean).map(escapeRegExp);
    for (const label of labels) {
      const pattern = new RegExp(`${label}[^。；\\n]{0,40}(?:为|=|是|约)?\\s*(?:0|零|没有|无)(?![\\d.])`, "i");
      if (pattern.test(answer)) {
        findings.push({
          code: "NULL_AS_ZERO", severity: "error", field: nullFact.field,
          message: `${nullFact.field} is null/absent in the tool payload but the answer presents it as zero`
        });
        break;
      }
    }
  }
  return findings;
}

function quarterOf(periodEnd) {
  const match = String(periodEnd || "").match(/^\d{4}-(\d{2})/);
  if (!match) return null;
  const month = Number(match[1]);
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  return `Q${Math.floor((month - 1) / 3) + 1}`;
}

function periodFinding(answer, fact, token) {
  for (const context of contextAround(answer, token)) {
    const form = context.match(/10-?([QK])/i);
    if (form && fact.form && form[1].toUpperCase() !== String(fact.form).replace(/^10-?/i, "").toUpperCase()) {
      return { code: "PERIOD_MISMATCH", severity: "error", field: fact.field, message: `answer says 10-${form[1].toUpperCase()} but fact is ${fact.form}` };
    }
    if (/季度|季报|本季/.test(context) && fact.form === "10-K") {
      return { code: "PERIOD_MISMATCH", severity: "error", field: fact.field, message: `answer presents an annual 10-K fact as a quarter: ${fact.periodEnd}` };
    }
    if (/年度|全年|年报/.test(context) && fact.form === "10-Q") {
      return { code: "PERIOD_MISMATCH", severity: "error", field: fact.field, message: `answer presents a quarterly 10-Q fact as annual: ${fact.periodEnd}` };
    }
    const year = context.match(/20\d{2}/);
    if (year && fact.periodEnd && year[0] !== String(fact.periodEnd).slice(0, 4)) {
      return { code: "PERIOD_MISMATCH", severity: "error", field: fact.field, message: `answer year ${year[0]} != fact period ${fact.periodEnd}` };
    }
    const quarter = context.match(/\bQ([1-4])\b/i);
    const factQuarter = quarterOf(fact.periodEnd);
    if (quarter && factQuarter && `Q${quarter[1]}` !== factQuarter) {
      return { code: "PERIOD_MISMATCH", severity: "error", field: fact.field, message: `answer quarter Q${quarter[1]} != fact period ${fact.periodEnd}` };
    }
  }
  return null;
}

function unitFinding(answer, fact, token) {
  if (!fact.unit) return null;
  for (const context of contextAround(answer, token)) {
    if (fact.unit === "USD" && /人民币|CNY|RMB|港元|HKD|欧元|EUR/i.test(context)) {
      return { code: "UNIT_MISMATCH", severity: "error", field: fact.field, message: `answer currency differs from fact unit ${fact.unit}` };
    }
    if (fact.unit !== "USD" && /美元|USD/i.test(context)) {
      return { code: "UNIT_MISMATCH", severity: "error", field: fact.field, message: `answer currency differs from fact unit ${fact.unit}` };
    }
  }
  return null;
}

function calculationFindings(answer) {
  const findings = [];
  const text = String(answer || "").replace(/×/g, "*").replace(/÷/g, "/");
  const pattern = /([0-9][0-9,.\s+\-*/()%]{1,120})=\s*([-+]?\d[\d,]*(?:\.\d+)?)/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const expression = match[1].trim();
    if (!/[+\-*/]/.test(expression)) continue;
    const after = text.slice(match.index + match[0].length);
    if (/^\s*[+\-*/]/.test(after)) continue; // chained expression, not a final result
    const expected = Number(match[2].replace(/,/g, ""));
    let actual;
    try { actual = evaluateExpression(expression).value; } catch { continue; }
    const suffix = text.slice(match.index + match[0].length, match.index + match[0].length + 12);
    const percent = /^\s*%/.test(suffix);
    if (!equationsMatch(actual, expected, 1e-8) && !(percent && equationsMatch(actual * 100, expected, 1e-8))) {
      findings.push({
        code: "CALCULATION_MISMATCH", severity: "error", expression,
        expected, actual, message: `${expression} = ${expected} is not reproducible (actual ${actual})`
      });
    }
    const context = text.slice(Math.max(0, match.index - 100), Math.min(text.length, match.index + match[0].length + 50));
    if (/百万|million/i.test(context) && /美元|USD|\$/i.test(context) &&
        /^\s*(?:美元|USD|\$)/i.test(suffix) && !/百万\s*(?:美元|美金)|million\s*(?:USD|dollars)/i.test(suffix)) {
      findings.push({
        code: "UNIT_SCALE_MISMATCH", severity: "error", expression,
        message: `result unit is dollars but the expression context is in millions; check the scale (${expression})`
      });
    }
  }
  return findings;
}

function unitScaleFindings(answer) {
  const findings = [];
  const text = String(answer || "");
  const pattern = /([-+]?\d[\d,]*(?:\.\d+)?)\s*(美元|USD|\$)/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const before = text.slice(Math.max(0, match.index - 100), match.index);
    const own = text.slice(match.index, match.index + match[0].length + 8);
    if (/百万|million/i.test(before) && !/(百万|million)\s*(?:美元|USD|dollars)/i.test(own)) {
      findings.push({
        code: "UNIT_SCALE_MISMATCH", severity: "error", expression: match[0],
        message: `result ${match[0]} is dollars but the surrounding computation is in millions`
      });
    }
  }
  return findings;
}

function claimTokens(value) {
  return claimOccurrences(value).map(item => item.token);
}

export function verifyClaims({ answer = "", prompt = "", toolCalls = [], intent = "unclear", redact = true } = {}) {
  const text = String(answer || "");
  const index = buildEvidenceIndex({ prompt, toolCalls, intent });
  const findings = [];
  const equations = arithmeticResults(text);
  const computedResults = equations.map(equation => equation.value);
  const occurrences = claimOccurrences(text);
  const selfContained = !index.externalFact && index.facts.length === 0 && index.promptNumbers.size >= 2;
  const unsupported = [...new Set(claimTokens(text))].filter(token => !isGroundedToken(token, index, text, computedResults));
  for (const token of unsupported) {
    // A local unverified operand may still be useful as a transparent draft.
    // It never excuses another occurrence outside a checked equation's operands.
    const localOnly = occurrences.filter(item => item.token === token).every(item =>
      equations.some(eq => item.start >= eq.operandStart && item.end <= eq.operandEnd));
    if (selfContained && localOnly) {
      findings.push({
        code: "DERIVED_UNVERIFIED", severity: "warning", token,
        message: `derived number ${token} is not individually reproducible from the prompt`
      });
    } else {
      findings.push({
        code: "UNSUPPORTED_NUMBER", severity: "error", token,
        message: `number ${token} is not present in the prompt or a tool payload`
      });
    }
  }

  for (const token of claimTokens(text)) {
    for (const match of matchingFacts(token, index, text)) {
      const period = periodFinding(text, match.fact, token);
      if (period) findings.push(period);
      const unit = unitFinding(text, match.fact, token);
      if (unit) findings.push(unit);
    }
  }
  findings.push(...calculationFindings(text));
  findings.push(...unitScaleFindings(text));
  findings.push(...nullToZeroFindings(text, index.nullFacts));

  if (index.facts.length && /业务|分部|segment|占比/i.test(text) && !index.facts.some(fact => /segment|business/i.test(String(fact.field || "")))) {
    findings.push({ code: "SEGMENT_SCOPE_UNVERIFIED", severity: "warning", message: "answer attributes a share to a segment/business line without segment-level evidence" });
  }
  if (index.externalFact && !index.types.includes(EVIDENCE_TYPES.PUBLIC_DOCUMENTED) && !index.types.includes(EVIDENCE_TYPES.TOOL_OBSERVED)) {
    findings.push({ code: "EXTERNAL_EVIDENCE_MISSING", severity: "warning", message: "external-fact question has no public/tool evidence; answer remains model interpretation" });
  }

  const deduped = [];
  const seen = new Set();
  for (const finding of findings) {
    const key = `${finding.code}|${finding.field || ""}|${finding.token || ""}|${finding.message || ""}`;
    if (!seen.has(key)) { seen.add(key); deduped.push(finding); }
  }
  const errors = deduped.filter(finding => finding.severity === "error");
  const redactedAnswer = redact && errors.length ? redactNumbers(text, errors.filter(f => f.code === "UNSUPPORTED_NUMBER").map(f => f.token)) : text;
  const evidenceProfile = {
    version: EVIDENCE_PROFILE_VERSION,
    types: [...new Set([...index.types, ...(text.trim() ? [EVIDENCE_TYPES.MODEL_INTERPRETATION] : []), ...(computedResults.length ? [EVIDENCE_TYPES.COMPUTED] : [])])],
    sources: index.sources,
    factCount: index.facts.length,
    periodCount: index.periods.size,
    nullFields: [...index.nullFields],
    hypothesisCount: (text.match(/(?:假设|可能|预计|如果|should|could|may|might)/gi) || []).length,
    externalFact: index.externalFact,
    unverifiedExternalFact: index.externalFact && !index.types.includes(EVIDENCE_TYPES.PUBLIC_DOCUMENTED) && !index.types.includes(EVIDENCE_TYPES.TOOL_OBSERVED),
    modelInterpretation: Boolean(text.trim())
  };
  return {
    answer: redactedAnswer,
    findings: deduped,
    errors,
    evidenceProfile,
    boundary: formatEvidenceBoundary(evidenceProfile, deduped)
  };
}

export function formatEvidenceBoundary(profile = {}, findings = []) {
  const parts = [];
  const types = new Set(profile.types || []);
  if (types.has(EVIDENCE_TYPES.USER_PROVIDED)) parts.push("用户提供数字（USER_PROVIDED）");
  if (types.has(EVIDENCE_TYPES.PUBLIC_DOCUMENTED)) parts.push("公开文件（PUBLIC_DOCUMENTED）");
  if (types.has(EVIDENCE_TYPES.COMPUTED)) parts.push("确定性计算（COMPUTED）");
  if (types.has(EVIDENCE_TYPES.TOOL_OBSERVED)) parts.push("工具观测（TOOL_OBSERVED）");
  if (profile.unverifiedExternalFact) parts.push("外部事实未取得公开证据（UNKNOWN）");
  if (findings.some(finding => finding.code === "UNSUPPORTED_NUMBER")) parts.push("未核实数字已标记");
  if (findings.some(finding => finding.code === "DERIVED_UNVERIFIED")) parts.push("自包含计算中的派生数字未逐项核验");
  if (findings.some(finding => finding.severity === "error" && finding.code !== "UNSUPPORTED_NUMBER")) parts.push("存在未通过的期间/单位/计算核验");
  if (profile.modelInterpretation) parts.push("模型解释（MODEL_INTERPRETATION）");
  if (!parts.length) return "";
  return `\n\n**证据边界**：${parts.join("；")}。`;
}
