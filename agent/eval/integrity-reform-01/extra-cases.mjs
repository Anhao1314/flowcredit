/*
 * agent/eval/integrity-reform-01/extra-cases.mjs — 新增反例
 *
 * 不做什么（硬约束）：
 *   1. 只调用现有函数与脚本化模型；不修改源码。
 *   2. 不联网；不把时间戳/ID 当作经济事实。
 *   3. 区分 REPRODUCED 与 PARTIAL。
 */
import { writeFile } from "node:fs/promises";
import { verifyClaims } from "../../src/evidence-profile.js";
import { createRiskAssistant } from "../../src/risk-assistant.js";
import { createAssessmentCases } from "../../src/assessment-cases.js";

const rows = [];

// P0-02b: a tool payload timestamp can ground an unrelated metric claim.
{
  const review = verifyClaims({
    answer: "净利润为 11 亿美元。",
    prompt: "查询该公司公开数据。",
    toolCalls: [{
      name: "lookup_public_company", ok: true,
      result: {
        ok: true,
        facts: [{ field: "revenueUsd", value: 100_000_000, form: "10-Q", filed: "2026-11-12", periodEnd: "2026-09-30" }],
        retrievedAt: "2026-12-09T11:59:00Z"
      }
    }]
  });
  rows.push({
    id: "P0-02b-payload-time",
    title: "工具 payload 的时间数字支撑无关净利润",
    errors: review.errors.length,
    findings: review.findings,
    answer: review.answer,
    reproduced: review.errors.length === 0
  });
}

// P0-02c: factMatches ±2% tolerance can treat a materially different value as the same fact.
{
  const review = verifyClaims({
    answer: "净利润为 10.2 亿美元。",
    prompt: "查询该公司公开数据。",
    toolCalls: [{
      name: "lookup_public_company", ok: true,
      result: { ok: true, facts: [{ field: "netIncomeUsd", value: 1_000_000_000, form: "10-Q", filed: "2026-11-12", periodEnd: "2026-09-30" }] }
    }]
  });
  const mismatch = review.findings.filter(item => item.code === "UNSUPPORTED_NUMBER");
  rows.push({
    id: "P0-02c-tolerance",
    title: "±2% fact tolerance 允许 2,000 万美元差异",
    errors: review.errors.length,
    findings: review.findings,
    reproduced: review.errors.length === 0 && mismatch.length === 0
  });
}

// P1-04: askRiskStream's non-streaming fallback drops principal.
{
  let routedPrincipal = null;
  const client = {
    model: "scripted-principal",
    configured: () => true,
    chat: async () => { throw Object.assign(new Error("model down"), { code: "MODEL_HTTP_ERROR" }); }
    // no chatStream -> supportsStreaming() false
  };
  const assistant = createRiskAssistant({
    client,
    registry: { schemas: [], get: () => null },
    audit: { nowMs: () => Date.now(), write: () => true },
    deterministicChat: async () => ({ status: 200, body: { answer: "fallback" } }),
    deterministicRouter: async ({ principal }) => {
      routedPrincipal = principal;
      return { answer: "deterministic router answer", tool: "lookup_public_company" };
    },
    cases: createAssessmentCases()
  });
  const result = await assistant.askRiskStream({
    prompt: "ACME 2024 年收入是多少？",
    modelConsent: true,
    sessionId: "s-principal",
    principal: "alice"
  });
  rows.push({
    id: "P1-04-stream-fallback-principal",
    title: "askRiskStream 非流式降级丢失 principal",
    routedPrincipal,
    answer: result.answer,
    authority: result.authority ?? null,
    reproduced: routedPrincipal !== "alice"
  });
}

const output = { generatedAt: new Date().toISOString(), evidence: "OFFLINE_DETERMINISTIC + SCRIPTED_MODEL", rows };
await writeFile(new URL("./extra-cases.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify(output, null, 2));
