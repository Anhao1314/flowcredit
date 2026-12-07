/*
 * agent/src/finch-context.js — Finch composer 的轻量会话上下文 v0.1
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只保存“最近查询的公开公司”这类导航上下文，不保存问题/回答正文、不保存权威数字。
 *   2. 以 X-FlowCredit-Session 为键；无 session 就不保存——不做全局兜底，避免串话。
 *   3. TTL 30 分钟、容量 100；过期即失效；不落盘。
 *   4. 不参与评分、校准、回放；只用于把“那它的现金呢”接回上一家公司。
 */

import { TtlSessionStore } from "../core/session-store.js";

export const FINCH_CONTEXT_TTL_MS = 30 * 60 * 1000;
export const FINCH_CONTEXT_MAX_ENTRIES = 100;

export function createFinchContext({ ttlMs = FINCH_CONTEXT_TTL_MS, maxEntries = FINCH_CONTEXT_MAX_ENTRIES, now = () => Date.now() } = {}) {
  const store = new TtlSessionStore({ ttlMs, maxEntries, now, refreshOnRead: true });
  return Object.freeze({
    getCompany(sessionId) {
      if (!sessionId) return null;
      const value = store.get(sessionId);
      return value && typeof value.company === "string" && value.company ? value.company : null;
    },
    setCompany(sessionId, company) {
      if (!sessionId || typeof company !== "string" || !company.trim()) return;
      store.set(sessionId, { company: company.trim() });
    }
  });
}