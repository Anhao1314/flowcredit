/*
 * agent/eval/integrity-reform-01/http-ledger.mjs — P0-07 HTTP 入口复现
 *
 * 不做什么（硬约束）：
 *   1. 使用真实 createFlowCreditServer + 真实 operating-research tool + 真实 validator。
 *   2. 模型是脚本化离线替身；不联网、不调用真实模型。
 *   3. 不修改核心源码、不写生产数据；临时 runtime 目录仅用于本次复现。
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.NODE_ENV = "test";
const { createFlowCreditServer } = await import("../../src/server.js");

const ledger = {
  currency: "USD",
  periodEnd: "2026-09-30",
  capacity: {
    capacityHours: 100,
    committedPaymentCents: 5000,
    sellingPricePerHourCents: 120,
    variableCostPerHourCents: 20,
    signedDemandHours: 35,
    paymentDueOn: "2026-10-05"
  }
};

let toolCallSerial = 0;
const toolRequests = [];
function requestFor(company, question) {
  return { company, period: "2026-09-30", question, operatingData: ledger };
}

function scriptedClient(executions) {
  return {
    model: "scripted-http-ledger",
    configured: () => true,
    async chat({ messages }) {
      const last = messages[messages.length - 1];
      const userText = [...messages].reverse().find(message => message.role === "user")?.content || "";
      const toolAlreadyReturned = messages.some(message => message.role === "tool");
      if (!toolAlreadyReturned) {
        const company = userText.includes("Company-B") ? "Company-B" : "Company-A";
        const question = company === "Company-B" ? "q2" : "q1";
        const args = requestFor(company, question);
        toolRequests.push(args);
        return {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [{
              id: `call-${++toolCallSerial}`,
              type: "function",
              function: { name: "study_business_question", arguments: JSON.stringify({ request: args }) }
            }]
          },
          usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 }
        };
      }
      const toolMessage = [...messages].reverse().find(message => message.role === "tool");
      try { executions.push(JSON.parse(toolMessage.content)); } catch { executions.push({ raw: toolMessage.content }); }
      return {
        message: { role: "assistant", content: "研究完成。" },
        usage: { prompt_tokens: 150, completion_tokens: 10, total_tokens: 160 }
      };
    },
    async chatStream() {
      throw new Error("stream not used");
    }
  };
}

const runtime = await mkdtemp(join(tmpdir(), "fc-ir01-http-"));
const env = {
  AUTH_ENABLED: "false",
  PUBLIC_DEMO_ENABLED: "true",
  NODE_ENV: "development",
  FC_RUNTIME_ROOT: runtime,
  FC_RESEARCH_HISTORY_DIR: join(runtime, "research")
};
const executions = [];
const server = createFlowCreditServer({
  env,
  riskAgentClient: scriptedClient(executions),
  riskAudit: { nowMs: () => Date.now(), write: () => true }
});

await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

async function ask(prompt, sessionId) {
  const response = await fetch(`${base}/api/v1/agent/ask`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt, modelConsent: true, sessionId })
  });
  return { status: response.status, body: await response.json() };
}

const requestA = requestFor("Company-A", "q1");
const requestB = requestFor("Company-B", "q2");
const first = await ask("请研究以下已提交记录：\n" + JSON.stringify(requestA), "http-ledger-s1");
const second = await ask("请研究以下已提交记录：\n" + JSON.stringify(requestB), "http-ledger-s1");

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "REAL_HTTP_SERVER + SCRIPTED_MODEL + REAL_TOOL + REAL_VALIDATOR",
  first: { status: first.status, ok: first.body?.data?.ok, answer: first.body?.data?.answer ?? null, code: first.body?.data?.code ?? null },
  second: { status: second.status, ok: second.body?.data?.ok, answer: second.body?.data?.answer ?? null, code: second.body?.data?.code ?? null },
  toolRequests: toolRequests.map(item => ({ company: item.company, period: item.period, question: item.question, capacityHours: item.operatingData?.capacity?.capacityHours ?? null })),
  reproduced: first.body?.data?.ok === true && second.body?.data?.ok === true &&
    toolRequests.some(item => item.company === "Company-A") && toolRequests.some(item => item.company === "Company-B")
};
await writeFile(new URL("./http-ledger.json", import.meta.url), JSON.stringify(output, null, 2));

server.closeAllConnections?.();
await new Promise(resolve => server.close(resolve));
await rm(runtime, { recursive: true, force: true });
console.log(JSON.stringify(output, null, 2));
