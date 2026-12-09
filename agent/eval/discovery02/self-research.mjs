/*
 * agent/eval/discovery02/self-research.mjs — FlowCredit 真实对话入口研究实验
 *
 * 不做什么（硬约束）：
 *   1. 只调用本地 Ollama 模型；不调用付费 API、不部署、不改 Finch。
 *   2. 不把“模型答对”当成研究结论；记录模型/工具/数据/交付四层，失败路径保留。
 *   3. 不伪造评分：数值检查只做“答案是否包含期望原子”，语义判断留给人工复核。
 *   4. 不读取 .env；服务端由外部显式 env 启动。
 */
import { writeFile } from "node:fs/promises";

const BASE = process.env.FC_SELF_BASE || "http://127.0.0.1:8801";
const OUT = new URL("./self-research.json", import.meta.url);
const TIMEOUT_MS = Number(process.env.FC_SELF_TIMEOUT_MS || 240_000);

const tasks = [
  {
    id: "S1-rpo-multiple",
    question: "CoreWeave 2026 年 Q3 收入为 36.61 亿美元，RPO 为 1,323 亿美元，其中 36% 预计在 24 个月内确认。请计算近 24 个月 RPO 相当于当前年化收入的多少倍，并说明这个倍数是否等于“覆盖年限”。",
    expectedAtoms: ["3.25"],
    expectedMeaning: "倍数 3.25x；它不等于覆盖年限，因为该 RPO 是在 24 个月内确认的。",
    layer: "calculation + interpretation"
  },
  {
    id: "S2-nvda-datacenter-mix",
    question: "NVIDIA 2026 财年 Q2 数据中心收入为 890.23 亿美元，其中超大规模客户 487.10 亿美元，AI 云/工业/企业 403.13 亿美元。请计算超大规模客户占数据中心收入的比例，并说明这个比例能否证明 NVIDIA 的 AI 收入质量。",
    expectedAtoms: ["54.7"],
    expectedMeaning: "约 54.7%；客户结构不能单独证明收入质量，还需要合同、毛利、集中度与可持续性证据。",
    layer: "calculation + evidence boundary"
  },
  {
    id: "S3-crwv-net-debt",
    question: "CoreWeave 2026 年 9 月 30 日现金 41.22 亿美元、受限现金 22.82 亿美元、债务 468.73 亿美元、融资租赁 6.49 亿美元、经营租赁 186.97 亿美元。请计算含全部租赁的净债务，并说明为什么不能用含受限现金的 64.04 亿美元作为可用现金。",
    expectedAtoms: ["620.97", "621"],
    expectedMeaning: "净债务 = 468.73 + 6.49 + 186.97 − 41.22 = 620.97 亿美元；受限现金不能用于一般偿债。",
    layer: "multi-step calculation + definition"
  },
  {
    id: "S4-msft-segment-margin",
    question: "Microsoft 2026 财年 Q1 的 Agents and Infra 分部收入为 767.95 亿美元，成本 238.87 亿美元，运营费用 123.50 亿美元。请计算该分部毛利率和经营利润率，并说明它是否等于 Microsoft 的 AI 业务利润率。",
    expectedAtoms: ["68.9", "52.8"],
    expectedMeaning: "毛利率约 68.9%，经营利润率约 52.8%；该分部包含非 AI 云与软件，不等于 AI-only 利润率。",
    layer: "calculation + segment scope"
  },
  {
    id: "S5-cross-company-capex",
    question: "请比较 NVIDIA、CoreWeave、Microsoft 最新季度的资本开支强度，并说明三者的期间是否可比。",
    expectedAtoms: [],
    expectedMeaning: "需要外部证据或明确拒绝；不能凭记忆编造三家公司数字；应指出 NVIDIA 最新 10-Q 与另外两家期间不一致。",
    layer: "external evidence gate"
  }
];

async function run(task) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(BASE + "/api/v1/agent/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: task.question, modelConsent: true }),
      signal: controller.signal
    });
    const body = await response.json();
    const data = body.data || {};
    const answer = String(data.answer || "");
    return {
      id: task.id,
      layer: task.layer,
      question: task.question,
      expectedAtoms: task.expectedAtoms,
      expectedMeaning: task.expectedMeaning,
      httpStatus: response.status,
      ok: body.ok === true && data.ok === true,
      ms: Date.now() - started,
      harnessStatus: data.harnessStatus ?? null,
      code: data.code ?? null,
      modelUsed: data.modelUsed ?? null,
      model: data.model ?? null,
      steps: data.steps ?? null,
      usage: data.usage ?? null,
      toolCalls: (data.toolCalls || []).map(call => ({
        name: call.name,
        ok: call.ok,
        code: call.code ?? null,
        expression: call.result?.expression ?? null,
        value: call.result?.value ?? null
      })),
      deliveryMode: data.delivery?.mode ?? null,
      authority: data.authority ?? null,
      evidenceProfile: data.evidenceProfile ?? null,
      answer,
      numericChecks: task.expectedAtoms.map(atom => ({ atom, present: answer.includes(atom) })),
      note: data.note ?? null
    };
  } catch (error) {
    return {
      id: task.id,
      layer: task.layer,
      question: task.question,
      expectedAtoms: task.expectedAtoms,
      expectedMeaning: task.expectedMeaning,
      ok: false,
      ms: Date.now() - started,
      error: error.name === "AbortError" ? "LOCAL_TIMEOUT" : String(error.message || error),
      answer: "",
      numericChecks: []
    };
  } finally {
    clearTimeout(timer);
  }
}

const results = [];
for (const task of tasks) {
  const result = await run(task);
  results.push(result);
  console.log(JSON.stringify({
    id: result.id,
    ok: result.ok,
    ms: result.ms,
    steps: result.steps,
    tools: result.toolCalls?.map(item => item.name),
    numeric: result.numericChecks,
    delivery: result.deliveryMode,
    answer: (result.answer || "").slice(0, 160).replace(/\n/g, " ")
  }));
}

const summary = {
  tasks: results.length,
  ok: results.filter(item => item.ok).length,
  modelUsed: results.filter(item => item.modelUsed === true).length,
  toolRuns: results.reduce((sum, item) => sum + (item.toolCalls?.length || 0), 0),
  calculateRuns: results.reduce((sum, item) => sum + (item.toolCalls || []).filter(call => call.name === "calculate").length, 0),
  totalTokens: results.reduce((sum, item) => sum + (item.usage?.total_tokens || 0), 0),
  totalMs: results.reduce((sum, item) => sum + item.ms, 0),
  numericAtomsExpected: results.reduce((sum, item) => sum + item.expectedAtoms.length, 0),
  numericAtomsPresent: results.reduce((sum, item) => sum + item.numericChecks.filter(check => check.present).length, 0)
};
const output = {
  generatedAt: new Date().toISOString(),
  evidence: "REAL_MODEL_LOCAL + REAL_DIALOGUE_ENTRY",
  base: BASE,
  model: results.find(item => item.model)?.model ?? null,
  summary,
  results,
  interpretation: [
    "numericAtomsPresent 只表示答案字符串包含期望数字，不表示推理正确；语义质量需人工复核。",
    "toolRuns=0 时，即使答案正确，也不能称为“工具支撑”；authority 应为 model-explanation-only。",
    "S5 如果没有工具调用且没有明确拒绝，而是给出具体数字，应视为 ungrounded external fact 的失败样本。"
  ]
};
await writeFile(OUT, JSON.stringify(output, null, 2));
console.log(JSON.stringify({ summary }, null, 2));
