/*
 * unified-gateway.js — protocol-independent principal, session and history boundary.
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 不包含经济研究、评分或证据判断；只做身份、会话作用域、并发锁和历史读取。
 *   2. 不信任客户端自报的 principal；只从部署注入的 FC_GATEWAY_API_KEYS 映射身份。
 *   3. 共享 Bearer 只代表 legacy single-tenant，不得冒充独立 principal。
 *   4. 不修改研究结果中的权威数字或证据，只替换外部可见的 session/case 标识。
 *   5. 进程内 active 集合只提供单进程并发保护；跨进程幂等/锁仍是部署责任。
 */
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

export const GATEWAY_PATH = "/api/v1/gateway";
export const GATEWAY_VERSION = "flowcredit.gateway/v1";
const LEGACY_PRINCIPAL = "legacy-single-tenant";

function digest(value) {
  return createHash("sha256").update(String(value)).digest();
}

export function scopedId(principal, value) {
  const h = createHash("sha256").update(JSON.stringify([principal, value])).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Stable research identity for a principal + company + question scope. */
export function researchIdFor(sessionId, company, question) {
  return scopedId(LEGACY_PRINCIPAL, [sessionId, company, question]);
}

/** Research identity for a principal-scoped session; never reuse the legacy namespace. */
export function principalResearchId(principal, sessionId, company, question) {
  return principal === LEGACY_PRINCIPAL
    ? researchIdFor(sessionId, company, question)
    : scopedId(principal, [sessionId, company, question]);
}

/**
 * Parse FC_GATEWAY_API_KEYS as {"principal-id":"secret"}.
 * Invalid configuration fails at startup rather than silently granting legacy access.
 */
export function createGatewayIdentity(env = {}) {
  const raw = env.FC_GATEWAY_API_KEYS;
  if (raw == null || String(raw).trim() === "") {
    return () => null;
  }
  let configured;
  try {
    configured = JSON.parse(String(raw));
  } catch {
    throw new TypeError("Invalid FC_GATEWAY_API_KEYS: must be a JSON object");
  }
  if (!configured || typeof configured !== "object" || Array.isArray(configured)) {
    throw new TypeError("Invalid FC_GATEWAY_API_KEYS: must be a JSON object");
  }
  const entries = Object.entries(configured);
  if (entries.length > 100 || entries.some(([id, key]) =>
    !id || id.length > 128 || typeof key !== "string" || key.length < 16) ||
    new Set(entries.map(([, key]) => key)).size !== entries.length) {
    throw new TypeError("Invalid FC_GATEWAY_API_KEYS: 1-100 unique principals, keys >= 16 chars");
  }
  const keys = entries.map(([id, key]) => [id, digest(key)]);
  return req => {
    const token = /^Bearer\s+([^\s]+)$/i.exec(String(req.headers.authorization || ""))?.[1];
    if (!token) return null;
    const candidate = digest(token);
    return keys.find(([, key]) => key.length === candidate.length && timingSafeEqual(key, candidate))?.[0] ?? null;
  };
}

/**
 * Protocol-independent identity and concurrency boundary. No business logic here.
 * ask/stream delegate to the existing risk agent; history delegates to researchHistory.
 */
/**
 * Principal → research-id ownership. IDs are derived from principal scoped session ids,
 * so a record created through the gateway can be attributed only if we remember the
 * mapping at creation time. This is deliberately a process-local index (same boundary as
 * the idempotency store); a multi-instance deployment needs a shared store.
 */
export function createResearchOwnership() {
  const byPrincipal = new Map();
  return {
    record(principal, id) {
      if (!principal || !id) return;
      const set = byPrincipal.get(principal) ?? new Set();
      set.add(id);
      byPrincipal.set(principal, set);
    },
    owns(principal, id) {
      return Boolean(principal && id && byPrincipal.get(principal)?.has(id));
    }
  };
}

export function createUnifiedGateway({ agent, history }) {
  const active = new Set();

  function scope(parsed, principal) {
    const externalId = parsed.sessionId || randomUUID();
    return {
      externalId,
      internalId: principal === LEGACY_PRINCIPAL ? externalId : scopedId(principal, externalId)
    };
  }

  function activeKey(internalId) {
    return internalId;
  }

  async function ask(parsed, { principal = LEGACY_PRINCIPAL, signal } = {}) {
    const { externalId, internalId } = scope(parsed, principal);
    const key = activeKey(internalId);
    if (active.has(key)) {
      throw Object.assign(new Error("Research session is busy."), { code: "HARNESS_BUSY" });
    }
    active.add(key);
    try {
      const result = await agent.askRisk({ ...parsed, sessionId: internalId, signal, principal });
      return {
        ...result,
        sessionId: externalId,
        ...(result.assessmentTask ? { assessmentTask: { ...result.assessmentTask, caseId: externalId } } : {})
      };
    } finally {
      active.delete(key);
    }
  }

  function getHistory({ sessionId, company, question }, principal = LEGACY_PRINCIPAL) {
    const scoped = principal === LEGACY_PRINCIPAL ? sessionId : scopedId(principal, sessionId);
    return history.get(researchIdFor(scoped, company, question));
  }

  async function stream(parsed, { principal = LEGACY_PRINCIPAL, signal, onEvent } = {}) {
    const { externalId, internalId } = scope(parsed, principal);
    const key = activeKey(internalId);
    if (active.has(key)) {
      throw Object.assign(new Error("Research session is busy."), { code: "HARNESS_BUSY" });
    }
    active.add(key);
    try {
      return await agent.askRiskStream({
        ...parsed,
        sessionId: internalId,
        signal,
        principal,
        onEvent: event => {
          if (event?.type === "done" && event.result) {
            event = {
              ...event,
              result: {
                ...event.result,
                sessionId: externalId,
                ...(event.result.assessmentTask ? { assessmentTask: { ...event.result.assessmentTask, caseId: externalId } } : {})
              }
            };
          }
          onEvent?.(event);
        }
      });
    } finally {
      active.delete(key);
    }
  }

  return { ask, stream, getHistory };
}

export { LEGACY_PRINCIPAL };
