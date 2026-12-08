/*
 * agent/src/workflows/quant-research.js — 量化研究裁决工作流
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只编排研究工具；不训练新模型、不写引擎权重、不输出 PD/EL/额度。
 *   2. 标签口径必须披露：市场代理标签不是信用事件；小样本不构成验证。
 *   3. 任一步失败如实记录，不用空值或编造统计量补洞。
 */

import { buildFactorDiagnostics, renderFactorDiagnostics } from "./factor-diagnostics.js";

export const QUANT_RESEARCH_ID = "quant-research";

export const QUANT_RESEARCH = Object.freeze({
  id: QUANT_RESEARCH_ID,
  title: "量化研究裁决",
  description: "研究面板 → 因子 IC → 评分模型草案 → 回放 → 校准，全部只读、可审计。",
  inputSchema: {
    type: "object",
    properties: {
      periods: { type: "integer", minimum: 4, maximum: 24, default: 24 }
    },
    additionalProperties: false
  }
});

async function safeExecute(tools, name, args) {
  try {
    return await tools.execute(name, args);
  } catch (error) {
    return { ok: false, code: error?.code || "TOOL_EXECUTION_ERROR", message: String(error?.message || error) };
  }
}

function number(value, digits = 3) {
  return typeof value === "number" && Number.isFinite(value) ? Number(value.toFixed(digits)) : "n/a";
}

export async function runQuantResearch(input = {}, { tools, signal = null } = {}) {
  if (!tools || typeof tools.execute !== "function") {
    return { ok: false, workflow: QUANT_RESEARCH_ID, code: "TOOLS_UNAVAILABLE", message: "deterministic tools are not configured" };
  }
  const periods = Number.isInteger(input.periods) ? input.periods : 24;
  if (periods < 4 || periods > 24) {
    return { ok: false, workflow: QUANT_RESEARCH_ID, code: "INVALID_INPUT", message: "periods must be an integer between 4 and 24" };
  }
  signal?.throwIfAborted();
  const panel = await safeExecute(tools, "build_research_panel", { periods });
  const steps = [{ tool: "build_research_panel", ok: panel?.ok === true, code: panel?.code ?? null }];
  if (!panel?.ok) {
    return {
      ok: false, workflow: QUANT_RESEARCH_ID, code: panel?.code || "PANEL_UNAVAILABLE",
      message: `research panel failed: ${panel?.message || "unknown error"}`, steps
    };
  }
  const panelId = panel.panelId;
  signal?.throwIfAborted();
  const factor = await safeExecute(tools, "factor_report", { panelId });
  steps.push({ tool: "factor_report", ok: factor?.ok === true, code: factor?.code ?? null });
  signal?.throwIfAborted();
  const model = await safeExecute(tools, "build_scoring_model", { panelId, holdoutPeriods: 2 });
  steps.push({ tool: "build_scoring_model", ok: model?.ok === true, code: model?.code ?? null });
  signal?.throwIfAborted();
  const replay = await safeExecute(tools, "replay_report", { panelId });
  steps.push({ tool: "replay_report", ok: replay?.ok === true, code: replay?.code ?? null });
  signal?.throwIfAborted();
  const calibration = await safeExecute(tools, "calibration_report", { panelId });
  steps.push({ tool: "calibration_report", ok: calibration?.ok === true, code: calibration?.code ?? null });

  const lines = [
    "**量化研究裁决（只读）**",
    `- 面板：${panel.stats?.companies ?? "n/a"} 家公司 / ${panel.stats?.observations ?? "n/a"} 观测；标签：${panel.labelStatus ?? "n/a"}`,
    `- 面板 ID：${panelId}`
  ];
  let diagnostics = null;
  if (factor?.ok) {
    diagnostics = buildFactorDiagnostics(factor, { panelStats: panel.stats });
    lines.push("", renderFactorDiagnostics(diagnostics));
  } else {
    lines.push("", `**因子 IC**：未完成（${factor?.message || factor?.code || "unknown"}）。`);
  }
  if (model?.ok) {
    const factors = [...(model.model?.factors || [])].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 4);
    const walk = model.model?.walkForward || {};
    lines.push("", "**评分模型草案**");
    for (const item of factors) lines.push(`- ${item.factor}：权重 ${number(item.weight)}，方向 ${item.sign > 0 ? "+" : "−"}`);
    lines.push(`- Walk-forward：composite IC ${number(walk.compositeIc)} vs DD ${number(walk.ddIc)}`);
  } else {
    lines.push("", `**评分模型草案**：未完成（${model?.message || model?.code || "unknown"}）。`);
  }
  if (replay?.ok) {
    const rates = replay.rates || {};
    lines.push("", "**历史回放**", `- 召回 ${number(rates.recall)} / 误报率 ${number(rates.falsePositiveRate)} / 精确率 ${number(rates.precision)}`);
    lines.push(`- 标签：${replay.labelStatus === "credit-events" ? "显式信用事件" : "市场代理（前瞻 90 天），不是信用事件"}`);
  } else {
    lines.push("", `**历史回放**：未完成（${replay?.message || replay?.code || "unknown"}）。`);
  }
  if (calibration?.ok) {
    const ci = calibration.baseRateCi95 ? `${calibration.baseRateCi95.lower}–${calibration.baseRateCi95.upper}` : "n/a";
    lines.push("", "**校准表**", `- 基准事件率 ${number(calibration.baseRate, 4)}（95% CI ${ci}）；Brier ${number(calibration.brier?.inSample, 4)}`);
    lines.push(`- Walk-forward：${calibration.walkForward?.status ?? "n/a"}；单调性：${calibration.monotonicity?.ok ? "ok" : "违反/未验证"}`);
  } else {
    lines.push("", `**校准表**：未完成（${calibration?.message || calibration?.code || "unknown"}）。`);
  }
  const labelSource = factor?.labels?.source || diagnostics?.labels?.source || null;
  const labelBoundary = labelSource === "credit-events-file"
    ? "标签为显式信用事件库（有出处、人工核实），不是市场代理"
    : diagnostics?.labelStatus === "proxy-market"
      ? "标签为市场代理（前瞻 90 天市场跌幅），不是信用事件"
      : diagnostics?.labelStatus === "available"
        ? "标签为显式标签文件，不是市场代理，也不是自动核实的信用事件"
        : "无可用标签：IC/回放/校准不构成证据";
  lines.push("", `边界：${labelBoundary}；小样本回放/校准不是预测有效性证明；评分草案不接入引擎，采纳需人工评审 + 版本升级。`);
  return {
    ok: true,
    workflow: QUANT_RESEARCH_ID,
    status: "tool-result",
    answer: lines.join("\n"),
    panelId,
    steps,
    ...(diagnostics ? { diagnostics } : {})
  };
}
