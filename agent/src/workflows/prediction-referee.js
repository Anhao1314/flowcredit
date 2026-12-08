/*
 * agent/src/workflows/prediction-referee.js — 预测裁判工作流
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只读预测账本，不新增/修改/删除预测。
 *   2. FAIL 永久记录，原样报告；UNVERIFIABLE ≠ 通过。
 *   3. 不输出 PD / 股价预测 / 授信结论。
 */

export const PREDICTION_REFEREE_ID = "prediction-referee";

export const PREDICTION_REFEREE = Object.freeze({
  id: PREDICTION_REFEREE_ID,
  title: "预测裁判",
  description: "用最新 PIT 数据给冻结的预测账本记分：PASS/FAIL/PENDING/UNVERIFIABLE。",
  inputSchema: {
    type: "object",
    properties: { ticker: { type: "string", maxLength: 20 } },
    additionalProperties: false
  }
});

export async function runPredictionReferee(input = {}, { tools } = {}) {
  if (!tools || typeof tools.execute !== "function") {
    return { ok: false, workflow: PREDICTION_REFEREE_ID, code: "TOOLS_UNAVAILABLE", message: "deterministic tools are not configured" };
  }
  const ticker = typeof input.ticker === "string" ? input.ticker.trim() : "";
  if (ticker && ticker.length > 20) {
    return { ok: false, workflow: PREDICTION_REFEREE_ID, code: "INVALID_INPUT", message: "ticker must be at most 20 characters" };
  }
  let result;
  try {
    result = await tools.execute("check_predictions", ticker ? { ticker } : {});
  } catch (error) {
    return { ok: false, workflow: PREDICTION_REFEREE_ID, code: error?.code || "TOOL_EXECUTION_ERROR", message: String(error?.message || error) };
  }
  if (!result?.ok) {
    return {
      ok: false, workflow: PREDICTION_REFEREE_ID, code: result?.code || "PREDICTIONS_UNAVAILABLE",
      message: result?.message || "prediction ledger is not available"
    };
  }
  const summary = result.summary || {};
  const lines = [
    "**预测裁判**",
    `- 总数 ${summary.total ?? "n/a"}：PASS ${summary.pass ?? 0} / FAIL ${summary.fail ?? 0} / PENDING ${summary.pending ?? 0} / 不可验证 ${summary.unverifiable ?? 0}`
  ];
  for (const item of (result.predictions || []).slice(0, 12)) {
    const subject = item.subject?.ticker || item.subject?.name || "n/a";
    lines.push(`- ${subject} · ${item.metric || "n/a"}：**${item.status}** — ${item.claim || ""}`);
  }
  if (Array.isArray(result.dataNotes) && result.dataNotes.length) {
    lines.push("", "数据备注：", ...result.dataNotes.slice(0, 8).map(note => `- ${note}`));
  }
  lines.push("", "FAIL 是永久记录，不改写；不可验证不等于通过；账本只读。");
  return {
    ok: true,
    workflow: PREDICTION_REFEREE_ID,
    status: "tool-result",
    answer: lines.join("\n"),
    steps: [{ tool: "check_predictions", ok: true }],
    data: { summary, predictions: result.predictions ?? [], dataNotes: result.dataNotes ?? [] }
  };
}
