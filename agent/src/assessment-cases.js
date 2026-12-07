/*
 * 不做什么：不保存聊天正文、原始证据包、模型文本或权威评分；不写审计日志。
 * 落盘适用于使用专用目录的单实例部署；API 调用者必须保管好会话标识。
 */

import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { isAbsolute, join } from "node:path";
import { JsonCheckpointFile } from "../core/checkpoint-file.js";
import { TtlSessionStore } from "../core/session-store.js";

const VERSION = "flowcredit.assessment-case/v1";
const CASE_SCOPE_FIELDS = ["label", "periodStart", "periodEnd"];

export function mergeCaseDraft(previous, supplied) {
  if (!previous) return supplied;
  // A known subject or reporting period changed. Fields from that assessment
  // do not carry into the new one.
  const changedScope = CASE_SCOPE_FIELDS.some(key =>
    previous[key] != null && supplied[key] != null && previous[key] !== supplied[key]);
  if (changedScope) return supplied;
  const draft = { ...previous, ...supplied };
  if (Array.isArray(previous.evidence)) {
    draft.evidence = previous.evidence.filter(record => {
      const fields = Array.isArray(record.fields) ? record.fields : [record.field];
      return fields.every(field => !Object.hasOwn(supplied, field) || isDeepStrictEqual(previous[field], supplied[field]));
    });
  }
  return draft;
}

export function isHypotheticalPrompt(prompt) {
  return /如果|假如|假设|降到|升到|涨到|跌到|会怎样|会怎么样|what\s+if|what\s+happens\s+if|drop\s+to|rise\s+to|fall\s+to/i.test(prompt.replace(/如果(?=(?:信息|资料|数据|证据)(?:不足|不全|缺失))/g, ""));
}

export function createAssessmentCases({ directory = null } = {}) {
  if (directory && !isAbsolute(directory)) throw new TypeError("FC_ASSESSMENT_CASE_DIR must be absolute");
  const memory = new TtlSessionStore();
  const checkpoint = id => new JsonCheckpointFile(
    join(directory, createHash("sha256").update(id).digest("hex") + ".json"), { version: VERSION }
  );
  // Legacy short session IDs still work in memory. Only high-entropy-shaped
  // IDs can become long-lived lookup handles for persisted inputs.
  const isPersistent = id => directory && /^(?:chat-)?(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(id);
  function get(id) {
    if (!id) return null;
    const record = isPersistent(id) ? checkpoint(id).load() : memory.get(id);
    if (!record) return null;
    if (!Number.isSafeInteger(record.revision) || record.revision < 1 ||
      !record.draft || typeof record.draft !== "object" || Array.isArray(record.draft)) {
      throw new TypeError("Invalid assessment case checkpoint");
    }
    return structuredClone(record);
  }
  function save(id, expectedRevision, draft) {
    if (!id) return true;
    const current = get(id);
    if ((current?.revision ?? 0) !== expectedRevision) return false;
    if (current && isDeepStrictEqual(current.draft, draft)) return true;
    const record = { revision: expectedRevision + 1, draft };
    if (isPersistent(id)) checkpoint(id).save(record);
    else memory.set(id, structuredClone(record));
    return true;
  }
  return { get, save };
}

export function assessmentTask(caseId, assessment) {
  const needsEvidence = assessment.decisionStatus === "insufficient-evidence" ||
    assessment.readinessStatus === "limited";
  return {
    caseId: caseId ?? null,
    status: needsEvidence ? "waiting-for-evidence" : "completed",
    missingFields: [...new Set(Object.values(assessment.missingByGroup ?? {}).flat())],
    requiredActions: assessment.requiredActions ?? [],
    assessmentFingerprint: assessment.assessmentFingerprint ?? null
  };
}
