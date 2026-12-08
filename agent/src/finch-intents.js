/*
 * agent/src/finch-intents.js — Finch composer 的确定性意图路由 v0.1
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只路由到已有确定性工具/研究服务，不新增业务结论；答案里的数字原样搬运。
 *   2. 不调用模型；意图来自 risk-intents.js 的确定性/本地 TF-IDF 分类。
 *   3. 研究类路由（回放/校准）可能联网构建面板；超时或失败如实返回，不编造统计量。
 *   4. 不把工具结果写回评估草稿；what-if 只做纯函数重算。
 *   5. 路由失败时返回 null，由调用方回退到原有 chat guidance。
 */

import { classifyDeterministicIntent } from "./risk-intents.js";
import { extractNaturalLanguageDraft } from "./nl-draft-v01.js";
import { runCompanyDiscovery } from "./workflows/company-discovery.js";
import { runPublicCompanyDeepDive } from "./workflows/public-company-deep-dive.js";
import { runQuantResearch } from "./workflows/quant-research.js";
import { runDataHealth } from "./workflows/data-health.js";

const PERCENT = new Set(["validRatePct", "repaymentRatePct", "overdue30Pct", "top5ConcentrationPct", "dataCoveragePct"]);

const OVERRIDE_FIELDS = Object.freeze([
  { pattern: /回款率|还款率|repayment/i, field: "repaymentRatePct" },
  { pattern: /逾期率|overdue/i, field: "overdue30Pct" },
  { pattern: /前五大|top\s*5|top5/i, field: "top5ConcentrationPct" },
  { pattern: /客户|customer/i, field: "payingCustomers" },
  { pattern: /算力支出|compute\s*spend/i, field: "computeSpendUsd" },
  { pattern: /收入|revenue/i, field: "revenueUsd" },
  { pattern: /gpu\s*小时|gpu\s*hours/i, field: "gpuHours" },
  { pattern: /输入\s*token|input\s*tokens?/i, field: "inputTokensM" },
  { pattern: /输出\s*token|output\s*tokens?/i, field: "outputTokensM" },
  { pattern: /有效率|valid\s*rate/i, field: "validRatePct" },
  { pattern: /数据覆盖|data\s*coverage/i, field: "dataCoveragePct" }
]);

const GENERIC_COMPANY_TOKENS = new Set([
  "AI", "GPU", "CPU", "API", "SEC", "CEO", "CFO", "IPO", "LLM", "TAI", "CCI", "PD", "USD", "HK", "US"
]);

function cleanCompany(value) {
  return String(value || "")
    .replace(/\s+(?:20\d{2}-\d{2}-\d{2}|20\d{2}(?:\s*年)?|Q[1-4]|的).*$/i, "")
    .trim();
}

function companyFromPrompt(prompt) {
  const text = String(prompt || "").trim();
  const patterns = [
    /(?:评估|分析|判断|深挖|看看|查(?:一下|查|下)?|查询|look\s*up|check)\s*([A-Za-z][A-Za-z0-9.\- ]{1,40}?)(?=\s*(?:的|这家|公司|能|可以|信用|风险|偿债|杠杆|solvency|经营|财务|收入|现金|债务|承诺|算力|财报|$|[，,。？?]))/i,
    /^([A-Za-z][A-Za-z0-9.\- ]{1,40}?)\s*(?:的|在|最近|怎么样|如何|财务|收入|现金|债务|承诺|算力|财报|信用|风险|管理|治理|CEO|CFO)/i,
    /\b([A-Z]{2,5})\b/
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[1]) {
      const value = cleanCompany(match[1]);
      if (value && !GENERIC_COMPANY_TOKENS.has(value.toUpperCase())) return value;
    }
  }
  // Lookup verbs followed by an ASCII company token survive qualifiers such as
  // "2025 年收入" that the stricter look-ahead patterns above intentionally reject.
  const lookup = /(?:查(?:一下|查|下)?|查询|look\s*up|check)\s+([A-Za-z][A-Za-z0-9.\-]{1,40})/i.exec(text);
  if (lookup) {
    const value = cleanCompany(lookup[1]);
    if (value && !GENERIC_COMPANY_TOKENS.has(value.toUpperCase())) return value;
  }
  return null;
}

function parseAmount(prompt) {
  const tail = String(prompt).split(/(?:降到|升到|涨到|跌到|改成|调成|设为|drop\s+to|rise\s+to|fall\s+to|to)/i).pop() || prompt;
  const match = tail.match(/(-?\d+(?:\.\d+)?)\s*(%|％|美元|万|千|k|m)?/i);
  if (!match) return null;
  let value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const unit = String(match[2] || "").toLowerCase();
  if (unit === "万") value *= 10_000;
  else if (unit === "千" || unit === "k") value *= 1_000;
  else if (unit === "m") value *= 1_000_000;
  return { value, percent: unit === "%" || unit === "％" };
}

function parseOverride(prompt) {
  const spec = OVERRIDE_FIELDS.find(item => item.pattern.test(prompt));
  if (!spec) return null;
  const amount = parseAmount(prompt);
  if (!amount) return null;
  if (PERCENT.has(spec.field) && !amount.percent && amount.value > 100) return null;
  if (PERCENT.has(spec.field) && amount.value > 100) return null;
  if (!PERCENT.has(spec.field) && amount.percent) return null;
  return { field: spec.field, value: amount.value };
}

function formatNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-US") : String(value ?? "n/a");
}

const PUBLIC_METRICS = Object.freeze([
  { label: "现金", pattern: /现金|cash/i, fields: /cash/i, exclude: /operating cash flow|free cash flow/i },
  { label: "收入", pattern: /收入|营收|revenue/i, fields: /revenue|sales/i, exclude: /cost of revenue|cost of sales/i },
  { label: "债务", pattern: /债务|负债|debt|liabilit/i, fields: /debt|liabilit/i },
  { label: "利润", pattern: /利润|净利|净亏损|profit|income|loss/i, fields: /income|profit|loss/i }
]);

async function publicFinancials(prompt, tools, contextCompany = null) {
  const company = companyFromPrompt(prompt) || contextCompany;
  if (!company) {
    return {
      status: "tool-result", tool: "lookup_public_company",
      answer: "请给出要查的公司名称或股票代码，例如 CoreWeave 或 CRWV。我只查询 SEC EDGAR 的公开财务事实，不推断未披露的数据。"
    };
  }
  const result = await tools.execute("lookup_public_company", { query: company });
  if (!result?.ok || !result.company) {
    return {
      status: "tool-result", tool: "lookup_public_company",
      answer: `没有查到 ${company} 的 SEC 公开财务事实。${result?.message || "可能不在 SEC 覆盖范围，或名称需要更精确。"}`
    };
  }
  const allFacts = Array.isArray(result.facts) ? result.facts : [];
  const metric = PUBLIC_METRICS.find(item => item.pattern.test(prompt)) || null;
  const facts = (metric
    ? allFacts.filter(fact => {
      const label = `${fact.field || ""} ${fact.label || ""}`;
      return metric.fields.test(label) && !(metric.exclude && metric.exclude.test(label));
    })
    : allFacts).slice(0, 8);
  if (metric && !facts.length) {
    return {
      status: "tool-result", tool: "lookup_public_company",
      company: result.company.ticker || result.company.name || company,
      answer: `**${result.company.name}（${result.company.ticker}）**\nSEC 公开事实中没有匹配的${metric.label}字段；可用字段：${[...new Set(allFacts.map(fact => fact.label || fact.field))].slice(0, 8).join("、")}。`
    };
  }
  const lines = facts.map(fact => {
    const value = formatNumber(fact.value);
    const unit = fact.unit ? ` ${fact.unit}` : "";
    const meta = [fact.form, fact.periodEnd, fact.filed ? `filed ${fact.filed}` : null].filter(Boolean).join(" · ");
    return `- ${fact.label || fact.field}: ${value}${unit}${meta ? `（${meta}）` : ""}`;
  });
  return {
    status: "tool-result", tool: "lookup_public_company",
    company: result.company.ticker || result.company.name || company,
    answer: [
      `**${result.company.name}（${result.company.ticker}）公开财务${metric ? " · " + metric.label : ""}**`,
      lines.length ? lines.join("\n") : "SEC 返回了公司信息，但没有可展示的财务事实。",
      "",
      "来源：SEC EDGAR XBRL；以上是申报事实，不包含 Token/GPU/回款/客户集中度。完整 TAI/CCI 仍需经营数据。"
    ].join("\n")
  };
}

async function whatIf(prompt, draft, tools) {
  if (!draft || !Object.keys(draft).length) {
    return {
      status: "tool-result", tool: "what_if",
      answer: "先给本期经营数据，我才能做敏感性分析。例如：月收入 12 万美元，回款率 92%，付费客户 210。"
    };
  }
  const override = parseOverride(prompt);
  if (!override) {
    return {
      status: "tool-result", tool: "what_if",
      answer: "我可以对回款率、逾期率、客户数、收入、算力支出、GPU 小时等数值字段做敏感性分析。请给出字段和数字，例如：如果回款率降到 85% 会怎样？"
    };
  }
  const result = await tools.execute("what_if", { draft, overrides: { [override.field]: override.value } });
  if (!result?.assessed) {
    return {
      status: "tool-result", tool: "what_if",
      answer: `这次敏感性分析没有完成：${result?.reason || "当前草稿不满足评估条件"}。请先补齐评估所需字段。`
    };
  }
  const before = result.baseline || {};
  const after = result.after || {};
  const delta = result.delta || {};
  const lines = [
    `**敏感性：${override.field} → ${formatNumber(override.value)}**`,
    `- CCI: ${before.CCI ?? "n/a"} → ${after.CCI ?? "n/a"}${typeof delta.CCI === "number" ? `（${delta.CCI > 0 ? "+" : ""}${delta.CCI}）` : ""}`,
    `- TAI: ${before.TAI ?? "n/a"} → ${after.TAI ?? "n/a"}${typeof delta.TAI === "number" ? `（${delta.TAI > 0 ? "+" : ""}${delta.TAI}）` : ""}`,
    `- 等级: ${before.riskGrade ?? "n/a"} → ${after.riskGrade ?? "n/a"}`,
    `- 决策状态: ${before.decisionStatus ?? "n/a"} → ${after.decisionStatus ?? "n/a"}`
  ];
  if (delta.riskGrade) lines.push(`- 等级变化: ${delta.riskGrade}`);
  lines.push("", "确定性引擎重算，不是预测；其他字段保持不变。");
  return { status: "tool-result", tool: "what_if", answer: lines.join("\n") };
}

async function replay(research) {
  const built = await research.buildPanel({ periods: 8 });
  if (!built?.ok) {
    return { status: "tool-result", tool: "replay_report", answer: `研究面板没有构建成功：${built?.message || "数据源不可用"}。` };
  }
  const report = research.replayReport({ panelId: built.panelId });
  if (!report?.ok) {
    return { status: "tool-result", tool: "replay_report", answer: `回放没有完成：${report?.message || "面板已过期"}。` };
  }
  const rates = report.rates || {};
  return {
    status: "tool-result", tool: "replay_report",
    answer: [
      "**历史回放（8 季度面板）**",
      `- 覆盖：scored ${report.coverage?.scored ?? "n/a"} / labeled ${report.coverage?.labeled ?? "n/a"}；跳过缺资本数据 ${report.coverage?.skippedNoCapitalData ?? "n/a"}`,
      `- 召回：${rates.recall ?? "n/a"}；误报率：${rates.falsePositiveRate ?? "n/a"}；精确率：${rates.precision ?? "n/a"}`,
      `- 标签：${report.labelStatus === "credit-events" ? "显式信用事件" : "市场代理（前瞻 90 天跌幅），不是信用事件"}`,
      "",
      "这是小样本回放统计，不是预测有效性的证明；规则冻结，不做调参。"
    ].join("\n")
  };
}

async function calibration(research) {
  const built = await research.buildPanel({ periods: 24 });
  if (!built?.ok) {
    return { status: "tool-result", tool: "calibration_report", answer: `研究面板没有构建成功：${built?.message || "数据源不可用"}。` };
  }
  const report = research.calibrationReport({ panelId: built.panelId });
  if (!report?.ok) {
    return { status: "tool-result", tool: "calibration_report", answer: `校准表没有完成：${report?.message || "面板已过期"}。` };
  }
  const ci = report.baseRateCi95 ? `${report.baseRateCi95.lower}–${report.baseRateCi95.upper}` : "n/a";
  return {
    status: "tool-result", tool: "calibration_report",
    answer: [
      "**校准表（24 季度面板）**",
      `- 标注观测：${report.coverage?.labeled ?? "n/a"}；基准事件率：${report.baseRate ?? "n/a"}（95% CI ${ci}）`,
      `- Brier：${report.brier?.inSample ?? "n/a"}；LOO：${report.brier?.leaveOneOut?.score ?? "n/a"}；基准参考：${report.brier?.baseRateReference ?? "n/a"}`,
      `- Walk-forward：${report.walkForward?.status ?? "n/a"}（正例不足时不作证据）`,
      `- 单调性：${report.monotonicity?.ok ? "ok" : "违反（如实披露）"}`,
      "",
      "桶内事件率是样本统计，不是拟合违约概率；不输出 PD/EL。"
    ].join("\n")
  };
}

function usd(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "n/a";
  if (Math.abs(value) >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  return `$${value.toLocaleString("en-US")}`;
}

async function commitments(prompt, tools, contextCompany = null) {
  const company = companyFromPrompt(prompt) || contextCompany;
  if (!company) {
    return {
      status: "tool-result", tool: "fetch_public_commitments",
      answer: "请给出公司名称或股票代码，例如 CoreWeave 或 CRWV。我读取最新 10-K/10-Q/S-1 的算力/租赁承诺与流动性，属于文本抽取（documented 级），需要人工核对原文。"
    };
  }
  const result = await tools.execute("fetch_public_commitments", { query: company });
  if (!result?.ok || !result.company) {
    return {
      status: "tool-result", tool: "fetch_public_commitments",
      answer: `没有取到 ${company} 的承诺数据。${result?.message || "可能没有匹配的申报，或名称需要更精确。"}`
    };
  }
  const c = result.commitments || {};
  const lines = [
    `**${result.company.name}（${result.company.ticker}）算力/租赁承诺**`,
    `- 总承诺：${usd(c.aggregateCommittedSpendUsd)}`,
    `- 未来 12 个月：${usd(c.twelveMonthCommittedSpendUsd)}`,
    `- 流动性：${usd(c.liquidityUsd)}`,
    `- 保守覆盖：${c.commitmentCoverageConservativeX == null ? "n/a" : c.commitmentCoverageConservativeX + "x"}`
  ];
  if (result.filing) lines.push(`- 来源：${result.filing.form || "filing"} · filed ${result.filing.filed || "n/a"}`);
  lines.push("", "文本抽取为 documented 级，弱于 XBRL；抽不到即 null，不补零。请对照原文片段核对。");
  return { status: "tool-result", tool: "fetch_public_commitments", company: result.company.ticker || result.company.name || company, answer: lines.join("\n") };
}

async function predictions(prompt, tools) {
  const ticker = (String(prompt).match(/\b([A-Z]{2,5})\b/) || [])[1];
  const result = await tools.execute("check_predictions", ticker ? { ticker } : {});
  if (!result?.ok) {
    return { status: "tool-result", tool: "check_predictions", answer: `预测裁判没有完成：${result?.message || "账本未配置"}。` };
  }
  const s = result.summary || {};
  const lines = [
    "**预测裁判**",
    `- 总数 ${s.total ?? "n/a"}：PASS ${s.pass ?? 0} / FAIL ${s.fail ?? 0} / PENDING ${s.pending ?? 0} / 不可验证 ${s.unverifiable ?? 0}`
  ];
  for (const item of (result.predictions || []).slice(0, 6)) {
    const subject = item.subject?.ticker || item.subject?.name || "n/a";
    lines.push(`- ${subject} · ${item.metric || "n/a"}：**${item.status}** — ${item.claim || ""}`);
  }
  lines.push("", "FAIL 是永久记录，不改写；不可验证不等于通过。");
  return { status: "tool-result", tool: "check_predictions", answer: lines.join("\n") };
}

function knowledgeArgs(prompt) {
  const text = String(prompt || "").trim();
  if (/^算力(?:是什么|是什么意思|指什么|怎么理解)?[?？。.\s]*$/i.test(text)) return { overview: true };
  if (/知识图谱|图谱|overview|全貌|五条链/i.test(text)) return { overview: true };
  const chain = [
    [/物理链|physical/i, "physical"], [/商业链|commercial/i, "commercial"],
    [/金融链|financial/i, "financial"], [/信用链|credit/i, "credit"], [/主张链|thesis/i, "thesis"]
  ].find(([pattern]) => pattern.test(text));
  if (chain) return { chain: chain[1] };
  if (/前面|变现面|需求/i.test(text)) return { seam: "front" };
  if (/后面|支撑面|电力|芯片/i.test(text)) return { seam: "back" };
  if (/本体|计量|假流量/i.test(text)) return { seam: "core" };
  const concept = text
    .replace(/^(?:请问|请|帮我|解释一下|介绍一下|什么是|什么叫)/, "")
    .replace(/(?:是什么意思|是什么|怎么理解|在哪个链|属于哪个链|呢)[?？。.\s]*$/g, "")
    .trim();
  return concept ? { concept } : { overview: true };
}

async function knowledge(prompt, tools) {
  const result = await tools.execute("query_compute_knowledge", knowledgeArgs(prompt));
  if (!result?.ok) {
    return { status: "tool-result", tool: "query_compute_knowledge", answer: `知识图谱查询没有完成：${result?.message || "未命中"}。` };
  }
  if (result.concept) {
    const node = result.concept;
    const lines = [`**${node.label}**`, node.summary];
    for (const fact of (node.facts || []).slice(0, 5)) lines.push(`- ${fact.text}（来源：${fact.source}）`);
    if (node.related?.out?.length) lines.push(`- 下游：${node.related.out.slice(0, 3).map(edge => edge.label + " → " + edge.toLabel).join("；")}`);
    lines.push("", "图谱是领域底图，不是评估输入；评估数字仍来自确定性工具。");
    return { status: "tool-result", tool: "query_compute_knowledge", answer: lines.join("\n") };
  }
  if (result.concepts?.length) {
    return {
      status: "tool-result", tool: "query_compute_knowledge",
      answer: `命中多个概念：${result.concepts.slice(0, 8).map(node => node.label).join("、")}。请把问题收窄到一个概念。`
    };
  }
  if (result.chains?.length) {
    return {
      status: "tool-result", tool: "query_compute_knowledge",
      answer: result.chains.map(chain => `**${chain.label}**\n` + chain.steps.map(step => step.label).join(" → ")).join("\n\n")
    };
  }
  if (result.overview) {
    const stats = result.overview.stats || {};
    return {
      status: "tool-result", tool: "query_compute_knowledge",
      answer: `**算力知识图谱**\n- ${stats.nodes ?? "n/a"} 节点 / ${stats.edges ?? "n/a"} 边 / ${(result.overview.chains || []).length} 条链\n- 链条：${(result.overview.chains || []).map(chain => chain.label).join("、")}\n\n图谱是领域底图，不是评估输入。`
    };
  }
  return { status: "tool-result", tool: "query_compute_knowledge", answer: "知识图谱没有返回可展示内容。" };
}

async function factorResearch(research, tools, signal) {
  const built = await research.buildPanel({ periods: 8 });
  if (!built?.ok) {
    return { status: "tool-result", tool: "factor_report", answer: `研究面板没有构建成功：${built?.message || "数据源不可用"}。` };
  }
  const report = await tools.execute("factor_report", { panelId: built.panelId });
  if (!report?.ok) {
    return { status: "tool-result", tool: "factor_report", answer: `因子报告没有完成：${report?.message || "面板已过期"}。` };
  }
  const rows = (report.icSummary || [])
    .filter(item => typeof item.tStat === "number")
    .sort((a, b) => Math.abs(b.tStat) - Math.abs(a.tStat))
    .slice(0, 6);
  const lines = [
    "**因子报告（8 季度面板）**",
    `- 观测：${report.observations ?? "n/a"}；标签：${report.labelStatus ?? "n/a"}；IC 期数：${report.labels?.periods ?? 0}`
  ];
  if (rows.length) {
    lines.push("- 因子（按 |t| 排序）：");
    for (const row of rows) lines.push(`  - ${row.factor}：meanIC ${row.meanIc ?? "n/a"}，ICIR ${row.icir ?? "n/a"}，t ${row.tStat}`);
  } else if (report.labelStatus === "unavailable") {
    lines.push("- 没有标签，因此不报告 IC；只有覆盖/描述统计。");
  } else {
    lines.push("- 标签存在，但每期可用样本不足（<3）或 IC 无法计算，因此不报告 IC；只有覆盖/描述统计。");
  }
  lines.push("", "标签是市场代理时不是信用事件；这是探索性研究，不是已验证 alpha；评分模型不接入引擎。");
  return { status: "tool-result", tool: "factor_report", answer: lines.join("\n") };
}

async function scoringModel(research, tools, signal) {
  const built = await research.buildPanel({ periods: 8 });
  if (!built?.ok) {
    return { status: "tool-result", tool: "build_scoring_model", answer: `研究面板没有构建成功：${built?.message || "数据源不可用"}。` };
  }
  const result = await tools.execute("build_scoring_model", { panelId: built.panelId });
  if (!result?.ok) {
    return { status: "tool-result", tool: "build_scoring_model", answer: `评分模型草案没有完成：${result?.message || "标签不足"}。` };
  }
  const model = result.model || {};
  const factors = [...(model.factors || [])].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 6);
  const walk = model.walkForward || {};
  const lines = [
    "**评分模型草案（research-draft）**",
    `- 样本：${model.sampleWindow?.companies ?? "n/a"} 家 / ${model.sampleWindow?.observations ?? "n/a"} 观测；标签：${model.labelStatus ?? "n/a"}`
  ];
  for (const item of factors) lines.push(`- ${item.factor}：权重 ${item.weight}，方向 ${item.sign > 0 ? "+" : "−"}，meanIC ${item.meanIc ?? "n/a"}`);
  lines.push(`- Walk-forward：composite IC ${walk.compositeIc ?? "n/a"} vs DD ${walk.ddIc ?? "n/a"}（${walk.holdoutPeriods ?? 0} 期）`);
  lines.push("", "研究草案，不接入评估引擎；采纳需人工评审 + 版本升级。不是已验证 alpha。");
  return { status: "tool-result", tool: "build_scoring_model", answer: lines.join("\n") };
}

async function governance(prompt, tools, contextCompany = null) {
  const company = companyFromPrompt(prompt) || contextCompany;
  if (!company) return { status: "tool-result", tool: "query_governance_events", answer: "请给出美国上市公司名称或代码，例如 CoreWeave 或 CRWV。治理事件 overlay 只覆盖已核实的 8-K Item 5.02 记录。" };
  const result = await tools.execute("query_governance_events", { query: company });
  if (!result?.ok) return { status: "tool-result", tool: "query_governance_events", answer: `治理事件查询未完成：${result?.message || result?.code || "数据源不可用"}。` };
  const lines = [`**${company} 治理 / 关键人事件**`, `- 已核实事件：${result.count ?? 0}`];
  for (const event of (result.events || []).slice(0, 6)) {
    lines.push(`- ${event.eventDate || "日期未知"} · ${event.eventType || "event"} · ${event.person || ""}${event.role ? "（" + event.role + "）" : ""} · ${event.source || "来源未注明"}`);
  }
  lines.push("", "治理事件不是信用事件标签，不改变 TAI/CCI；空结果只表示 overlay 中没有已核实事件，不等于没有发生。");
  return { status: "tool-result", tool: "query_governance_events", answer: lines.join("\n") };
}

async function hkex(prompt, tools) {
  const name = companyFromPrompt(prompt) || (/(?:MiniMax|商汤|阿里|腾讯|美团|小米)/i.exec(prompt) || [])[0] || null;
  if (!name) return { status: "tool-result", tool: "query_hkex_filings", answer: "请给出港股公司名称或代码前缀，例如 MiniMax。港股公告与美股 SEC 是不同数据源。" };
  const result = await tools.execute("query_hkex_filings", { name, events: true });
  if (!result?.ok) return { status: "tool-result", tool: "query_hkex_filings", answer: `港股公告查询未完成：${result?.message || result?.code || "数据源不可用"}。` };
  const stocks = result.discovery?.stocks || [];
  const lines = [`**${name} 港股公告**`, stocks.length ? `- 匹配：${stocks.map(item => `${item.stockName || item.name || name} (${item.stockCode || item.stockId})`).join("、")}` : "- 未发现唯一股票"];
  for (const item of (result.announcements || []).slice(0, 6)) lines.push(`- ${item.date || "日期未知"} · ${item.title || "公告"}`);
  if (result.eventCandidates?.length) lines.push(`- 标题事件候选：${result.eventCandidates.map(item => item.keyword || item.label || item).slice(0, 5).join("、")}`);
  lines.push("", "港股公告标题是候选标记，不是已核实信用事件；未返回的数字不得引用。");
  return { status: "tool-result", tool: "query_hkex_filings", answer: lines.join("\n") };
}

function periodFromPrompt(prompt) {
  const exact = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(String(prompt));
  return exact ? exact[1] : null;
}

async function operatingResearch(prompt, tools, contextCompany, publicDemo, sessionId = null, signal = null, principal = "legacy-single-tenant") {
  const company = companyFromPrompt(prompt) || contextCompany;
  if (!company) return null;
  const period = periodFromPrompt(prompt);
  if (!period) {
    return { status: "tool-result", tool: "study_business_question", answer: "经营研究需要明确的报告期（YYYY-MM-DD）和公司。请补充期间；我不会用当前日期或其他期间代替。" };
  }
  if (publicDemo && /"operatingData"\s*:/.test(prompt)) {
    return { status: "tool-result", tool: "study_business_question", answer: "私人经营账簿不应通过匿名公开页面提交。请使用带 principal 凭据的 /api/v1/gateway 或受保护的 /api/v1/research；公开页面只做公开事实研究。" };
  }
  let result;
  try {
    result = await tools.execute("study_business_question", { request: { company, period, question: String(prompt).trim() } }, { prompt, sessionId, signal, principal });
  } catch (error) {
    return { status: "tool-result", tool: "study_business_question", answer: `经营研究未完成：${String(error?.message || error)}` };
  }
  if (!result || typeof result.answer !== "string" || !result.answer.trim()) {
    return { status: "tool-result", tool: "study_business_question", answer: `经营研究未完成：${result?.message || result?.code || "缺少可核验输入"}。` };
  }
  // Preserve the full research result (evidence, hypotheses, revision, researchId) so the
  // gateway history and the UI can show what was actually computed.
  return {
    ...result,
    status: result.status === "partial-analysis" ? "tool-result" : "insufficient-evidence",
    tool: "study_business_question",
    answer: result.answer
  };
}

/**
 * 返回 { status:"tool-result", answer, tool } 或 null。
 * draft 来自当前会话的评估草稿；research 为 createResearchService 的实例。
 * publicDemo=true 时拒绝匿名提交私人经营账簿。
 */
export async function routeFinchIntent(prompt, { draft = null, tools, research, company = null, publicDemo = false, sessionId = null, signal = null, principal = "legacy-single-tenant" } = {}) {
  if (!tools || typeof tools.execute !== "function") return null;
  const contextCompany = typeof company === "string" && company ? company : null;
  // “还缺哪些数据？”是草稿补证问题，不是公开公司财务查询；语义路由会误命中 public-financials。
  if (/还缺|缺哪些|缺什么|需要补|补充什么|missing|what\s+.*missing/i.test(prompt)) {
    return draft
      ? null
      : { status: "tool-result", tool: "validate_draft", answer: "请先提供公司名称、报告期和已有经营字段（或公开公司代码）。没有草稿时无法判断缺哪些字段；我不会编造缺失值。" };
  }
  const extractedCompany = companyFromPrompt(prompt);
  const companyName = extractedCompany || contextCompany;
  const asksAssessment = /评估|信用风险|交易对手|偿债|杠杆|风险|solvency|credit\s*risk|assess/i.test(prompt);
  if (/(港股|港交所|HKEX)/i.test(prompt)) return hkex(prompt, tools);
  if (companyName && /深挖|deep\s*dive|全面.*公开|公开.*(?:承诺|治理)/i.test(prompt)) {
    const result = await runPublicCompanyDeepDive({ company: companyName }, { tools });
    return result.ok
      ? { ...result, tool: "public-company-deep-dive" }
      : { status: "tool-result", tool: "public-company-deep-dive", answer: result.message || "公开公司深挖未完成。" };
  }
  if (companyName && /治理|管理层|CEO|CFO|辞任|复任|governance/i.test(prompt)) {
    return governance(prompt, tools, contextCompany);
  }
  if (companyName && /经营研究|收入质量|增长.*现金|现金.*增长|回款.*现金|算力承诺.*覆盖|单位经济|token.*经济/i.test(prompt)) {
    const result = await operatingResearch(prompt, tools, contextCompany, publicDemo, sessionId, signal, principal);
    if (result) return result;
  }
  if (companyName && /^查(?:一下|查|下)?\s/i.test(prompt) && !asksAssessment) {
    return publicFinancials(prompt, tools, contextCompany);
  }
  if (/量化研究|研究裁决|完整研究|跑一下量化研究|因子.*回放.*校准/i.test(prompt)) {
    const result = await runQuantResearch({ periods: 24 }, { tools, signal });
    return result.ok
      ? { ...result, tool: "quant-research" }
      : { status: "tool-result", tool: "quant-research", answer: result.message || "量化研究未完成。" };
  }
  // "数据覆盖率 100%" is a required intake field name, not a panel-health request.
  // "数据覆盖率 100%" is a required intake field name, not a panel-health request.
  const panelHealth = /数据健康|覆盖检查|面板健康|数据缺口|data\s*health/i.test(prompt) ||
    (/数据覆盖/i.test(prompt) && !/数据覆盖(?:率)?\s*[：:]?\s*\d/.test(prompt));
  if (panelHealth) {
    const result = await runDataHealth({ periods: 24 }, { tools });
    return result.ok
      ? { ...result, tool: "data-health" }
      : { status: "tool-result", tool: "data-health", answer: result.message || "数据健康检查未完成。" };
  }
  const extractedUser = extractNaturalLanguageDraft(prompt).draft || {};
  const userDraft = { ...extractedUser, ...(draft || {}) };
  const userFieldCount = Object.keys(userDraft)
    .filter(field => !["label", "periodStart", "periodEnd"].includes(field)).length;
  const hasPublicFields = ["totalDebtUsd", "cashAndCashEquivalentsUsd", "interestExpenseUsd"]
    .some(field => userDraft[field] != null);
  // 用户只给公司名/代码、没有足够经营数据时，先查公开数据；已有 3+ 经营字段则走正常评估。
  if (companyName && asksAssessment && !hasPublicFields && userFieldCount < 3) {
    const discovered = await runCompanyDiscovery(tools, companyName, userDraft);
    if (discovered) {
      if (discovered.draft && Object.keys(userDraft).length) {
        // 用户明确给出的字段优先于公开源，避免公开数据覆盖用户口径。
        discovered.draft = { ...discovered.draft, ...userDraft };
      }
      return discovered;
    }
  }
  const { intent } = classifyDeterministicIntent(prompt);
  const financialFollowUp = Boolean(contextCompany) && /现金|收入|债务|利润|财报|财务|市值|股价|毛利|营业|现金流/i.test(prompt);
  if (intent === "public-financials" || (intent === "unclear" && financialFollowUp)) {
    // Semantic routing can false-positive on "还缺哪些数据？"; only take this route when
    // a company is extractable, the prompt explicitly asks for public filings, or a
    // session already carries the company from the previous public-company turn.
    const extracted = companyFromPrompt(prompt);
    const explicitPublic = /公开|财报|财务数据|SEC|10-[QK]|年报|季报|上市公司|股票代码|ticker/i.test(prompt);
    if (!extracted && !contextCompany && !explicitPublic) return null;
    return publicFinancials(prompt, tools, contextCompany);
  }
  if (intent === "what-if") return whatIf(prompt, draft, tools);
  if (intent === "replay") return replay(research);
  if (intent === "calibration") return calibration(research);
  if (intent === "predictions") return predictions(prompt, tools);
  if (intent === "commitments") return commitments(prompt, tools, contextCompany);
  if (intent === "knowledge") return knowledge(prompt, tools);
  if (intent === "research") return factorResearch(research, tools, signal);
  if (intent === "scoring-model") return scoringModel(research, tools, signal);
  return null;
}