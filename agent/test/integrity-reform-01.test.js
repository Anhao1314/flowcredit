import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRiskAssistant } from "../src/risk-assistant.js";
import { createAssessmentCases } from "../src/assessment-cases.js";
import { createOperatingResearchTool } from "../src/operating-research-tool.js";
import { validateResearchRequest } from "../src/business-research.js";
import { researchSchemas } from "../src/finch-research-contract.js";

// Synthetic fixtures only. No provider or SEC transport is used.
for (const method of ["askRisk", "askRiskStream"]) {
  for (const consent of [false, undefined]) {
    test(`IR01 consent: ${method}, consent=${consent}, ungrounded router answer`, async () => {
      let calls = 0;
      const assistant = createRiskAssistant({
        client: {
          model: "scripted", configured: () => true,
          chat: async () => { calls++; return { message: { content: "No verified figure." } }; },
          chatStream: async () => { calls++; return { message: { content: "No verified figure." } }; }
        },
        registry: { schemas: [], get: () => null },
        cases: createAssessmentCases(),
        audit: { nowMs: () => Date.now(), write: () => true },
        deterministicChat: async () => ({ status: 200, body: { answer: "No data" } }),
        deterministicRouter: async () => ({ answer: "净利润为 98765 美元。", tool: "synthetic-router" })
      });
      const result = await assistant[method]({ prompt: "解释经营现金流。", modelConsent: consent });
      assert.equal(calls, 0, "neither generation nor repair may call the model");
      assert.notEqual(result.modelUsed, true);
      assert.match(result.answer, /未核实/, "local verification remains active");
      assert.equal(result.repair?.attempted, false);
    });
  }
}

for (const method of ["askRisk", "askRiskStream"]) {
  test(`IR01 R1: ${method} does not repair a router-replaced answer`, async () => {
    let calls = 0;
    const generate = async () => {
      calls++;
      return { message: { content: "No verified figure." }, usage: { total_tokens: 10 } };
    };
    const assistant = createRiskAssistant({
      client: { model: "scripted", configured: () => true, chat: generate, chatStream: generate },
      registry: { schemas: [], get: () => null }, cases: createAssessmentCases(),
      audit: { nowMs: () => Date.now(), write: () => true },
      deterministicChat: async () => ({ status: 200, body: { answer: "No data" } }),
      deterministicRouter: async () => ({ answer: "净利润为 98765 美元。", tool: "synthetic-router" })
    });
    const result = await assistant[method]({ prompt: "CoreWeave 的净利润是多少？", modelConsent: true });
    assert.equal(result.delivery?.reason, "router-rescue");
    assert.equal(calls, 1, "the model ran initially, but must not repair deterministic router prose");
    assert.equal(result.modelUsed, true, "do not erase historical model use");
    assert.equal(result.repair?.attempted, false);
    assert.match(result.answer, /未核实/);
  });
}

const ledger = {
  currency: "USD", periodEnd: "2026-09-30",
  capacity: { capacityHours: 100, committedPaymentCents: 5000, sellingPricePerHourCents: 120,
    variableCostPerHourCents: 20, signedDemandHours: 35, paymentDueOn: "2026-10-05" }
};
function request(company = "Company-A", question = "q1", period = ledger.periodEnd) {
  return { company, period, question, operatingData: structuredClone(ledger) };
}

test("IR01 ledger: same-subject follow-up works; relabel without new submission is rejected", async () => {
  const executions = [];
  const tool = createOperatingResearchTool({
    ledgerStore: new Map(), validateResearchRequest, researchSchemas,
    studyBusinessQuestion: async input => { executions.push(input); return { ok: true }; }
  });
  const context = { principal: "alice", sessionId: "s1", prompt: JSON.stringify(request()) };
  assert.equal((await tool.execute({ request: request() }, context)).ok, true);
  const follow = { ...context, prompt: "继续研究同一账簿。" };
  assert.equal((await tool.execute({ request: request("Company-A", "q2") }, follow)).ok, true);
  const wrong = await tool.execute({ request: request("Company-B", "q2") }, follow);
  assert.equal(wrong.code, "UNGROUNDED_RESEARCH_SCOPE");
  const period = await tool.execute({ request: request("Company-A", "q2", "2026-10-31") }, follow);
  assert.equal(period.code, "UNGROUNDED_RESEARCH_SCOPE");
  assert.equal(executions.length, 2);
  // A fresh, explicitly scoped submission is a different user authorization.
  const fresh = request("Company-B", "q2");
  assert.equal((await tool.execute({ request: fresh }, { ...context, prompt: JSON.stringify(fresh) })).ok, true);
  assert.equal(executions.length, 3);
  assert.equal(executions[2].company, "Company-B");
});

test("IR01 ledger: principal/session tuple does not alias on a delimiter", async () => {
  const tool = createOperatingResearchTool({
    ledgerStore: new Map(), validateResearchRequest, researchSchemas,
    studyBusinessQuestion: async () => ({ ok: true })
  });
  const first = request();
  assert.equal((await tool.execute({ request: first }, {
    principal: "alice|s", sessionId: "1", prompt: JSON.stringify(first)
  })).ok, true);
  const second = await tool.execute({ request: first }, {
    principal: "alice", sessionId: "s|1", prompt: "continue"
  });
  assert.equal(second.code, "UNGROUNDED_OPERATING_DATA");
});

test("IR01 L5: current submitted ledger overrides cached evidence, not vice versa", async () => {
  const executions = [];
  const tool = createOperatingResearchTool({
    ledgerStore: new Map(), validateResearchRequest, researchSchemas,
    studyBusinessQuestion: async input => { executions.push(input); return { ok: true }; }
  });
  const old = request();
  const next = request("Company-A", "q2");
  next.operatingData.capacity.capacityHours = 200;
  const context = { principal: "alice", sessionId: "freshness", prompt: JSON.stringify(old) };
  assert.equal((await tool.execute({ request: old }, context)).ok, true);
  const update = { ...context, prompt: JSON.stringify(next) };
  const stale = await tool.execute({ request: request("Company-A", "q2") }, update);
  assert.equal(stale.code, "STALE_OPERATING_DATA");
  assert.equal(executions.length, 1);
  assert.equal((await tool.execute({ request: next }, update)).ok, true);
  assert.equal(executions[1].operatingLedgers.capacity.capacityHours, 200);
  assert.equal((await tool.execute({ request: next }, { ...context, prompt: "continue" })).ok, true);
  assert.equal(executions[2].operatingLedgers.capacity.capacityHours, 200);
  const conflicting = await tool.execute({ request: next }, {
    ...context, prompt: JSON.stringify(old) + "\n" + JSON.stringify(next)
  });
  assert.equal(conflicting.code, "AMBIGUOUS_OPERATING_DATA");
  assert.equal(executions.length, 3);
});

test("IR01 HTTP: an old ledger cannot be relabelled without a new user submission", async () => {
  const runtime = await mkdtemp(join(tmpdir(), "fc-integrity-http-"));
  process.env.NODE_ENV = "test";
  process.env.FC_RUNTIME_ROOT = runtime;
  const { createFlowCreditServer } = await import("../src/server.js");
  const observed = [];
  let serial = 0;
  const server = createFlowCreditServer({
    env: { NODE_ENV: "test", AUTH_ENABLED: "false", FC_RUNTIME_ROOT: runtime,
      FC_RESEARCH_HISTORY_DIR: join(runtime, "research") },
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false, facts: [] }) },
    riskAudit: { nowMs: () => Date.now(), write: () => true },
    riskAgentClient: {
      model: "scripted-http", configured: () => true,
      async chat({ messages }) {
        const current = messages.at(-1);
        if (current.role === "tool") {
          observed.push(JSON.parse(current.content));
          return { message: { content: "研究结果以工具返回为准。" } };
        }
        const subject = current.content.includes("Company-B") ? "Company-B" : "Company-A";
        return { message: { tool_calls: [{ id: "call-" + (++serial), type: "function",
          function: { name: "study_business_question", arguments: JSON.stringify({
            request: request(subject, subject === "Company-A" ? "q1" : "q2")
          }) } }] } };
      }
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const endpoint = "http://127.0.0.1:" + server.address().port + "/api/v1/agent/ask";
    const ask = async prompt => {
      const response = await fetch(endpoint, { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt, modelConsent: true, sessionId: "ir01-http-s1" }) });
      return response.json();
    };
    await ask("研究以下提交的数据：" + JSON.stringify(request()));
    // No B ledger appears in the second user prompt; only the model proposes it.
    await ask("请研究 Company-B 的经营情况。");
    assert.equal(observed.length, 2);
    assert.equal(observed[0].result.company, "Company-A");
    assert.equal(observed[1].result.ok, false);
    assert.equal(observed[1].result.code, "UNGROUNDED_RESEARCH_SCOPE");
    assert.equal(observed[1].result.operatingLedgers, undefined);
  } finally {
    server.closeAllConnections?.();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await server.drainLogs();
    await rm(runtime, { recursive: true, force: true });
  }
});
