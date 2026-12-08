import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  OPERATING_RESEARCH_RUNTIME_FIELDS,
  OPERATING_RESEARCH_TOOL_NAME,
  createOperatingResearchTool
} from "../src/operating-research-tool.js";
import { validateResearchRequest } from "../src/business-research.js";
import { researchSchemas } from "../src/finch-research-contract.js";

const FIXTURE = JSON.parse(readFileSync(
  new URL("../contracts/finch-research-test-input.json", import.meta.url), "utf8"
));

function requestFixture() {
  const { modelConsent, ...request } = structuredClone(FIXTURE);
  return request;
}

function promptFor(request) {
  return "请研究以下已提交记录：\n" + JSON.stringify(request);
}

function createSpy(result = { ok: true, answer: "synthetic research" }) {
  const calls = [];
  const spy = async (input, context) => {
    calls.push({ input, context });
    return result;
  };
  spy.calls = calls;
  return spy;
}

function toolWith(overrides = {}) {
  return createOperatingResearchTool({
    studyBusinessQuestion: Object.hasOwn(overrides, "studyBusinessQuestion")
      ? overrides.studyBusinessQuestion
      : createSpy(),
    validateResearchRequest: overrides.validateResearchRequest ?? validateResearchRequest,
    researchSchemas: overrides.researchSchemas ?? researchSchemas
  });
}

test("study_business_question grounds the submitted ledger and forwards a validated request", async () => {
  const request = requestFixture();
  const spy = createSpy({ ok: true, answer: "synthetic research" });
  const tool = toolWith({ studyBusinessQuestion: spy });
  const prompt = promptFor(request);

  const result = await tool.execute({ request: structuredClone(request) }, { prompt, sessionId: "s-1" });

  assert.equal(result.ok, true);
  assert.equal(spy.calls.length, 1);
  const { input, context } = spy.calls[0];
  assert.equal(input.company, request.company);
  assert.equal(input.period, request.period);
  assert.equal(input.question, request.question);
  assert.equal(input.modelConsent, false, "the tool never grants nested model consent");
  assert.ok(input.operatingLedgers?.collections, "the published validator computes deterministic ledgers");
  assert.equal(Object.hasOwn(input, "researchId"), false);
  assert.equal(Object.hasOwn(input, "expectedRevision"), false);
  assert.equal(context.prompt, prompt, "the service receives the user prompt for scoped persistence");
  assert.equal(context.sessionId, "s-1");
});

test("tool schema requires one request object and hides runtime-owned fields", () => {
  const tool = toolWith();
  assert.equal(tool.name, OPERATING_RESEARCH_TOOL_NAME);
  assert.equal(tool.parameters.type, "object");
  assert.equal(tool.parameters.additionalProperties, false);
  assert.deepEqual(tool.parameters.required, ["request"]);

  const requestSchema = tool.parameters.properties.request;
  assert.equal(requestSchema.type, "object");
  assert.equal(requestSchema.additionalProperties, false);
  for (const field of OPERATING_RESEARCH_RUNTIME_FIELDS) {
    assert.equal(Object.hasOwn(requestSchema.properties, field), false, `${field} must not be exposed to the model`);
  }
  assert.deepEqual([...requestSchema.required].sort(), ["company", "period", "question"]);
});

test("model-tampered ledger rows are rejected before validation or service execution", async () => {
  const request = requestFixture();
  const tampered = structuredClone(request);
  tampered.operatingData.collections.payments[0].amountCents += 1;
  const spy = createSpy();
  const tool = toolWith({ studyBusinessQuestion: spy });

  const result = await tool.execute({ request: tampered }, { prompt: promptFor(request) });

  assert.equal(result.ok, false);
  assert.equal(result.code, "UNGROUNDED_OPERATING_DATA");
  assert.equal(spy.calls.length, 0);
});

test("scope relabeling cannot attribute a submitted ledger to another company", async () => {
  const request = requestFixture();
  const relabeled = { ...structuredClone(request), company: "Other Inference" };
  const spy = createSpy();
  const tool = toolWith({ studyBusinessQuestion: spy });

  const result = await tool.execute({ request: relabeled }, { prompt: promptFor(request) });

  assert.equal(result.ok, false);
  assert.equal(result.code, "UNGROUNDED_RESEARCH_SCOPE");
  assert.equal(spy.calls.length, 0);
});

test("evidence must quote the user message, not model-authored material", async () => {
  const request = requestFixture();
  const evidenceOnly = {
    company: request.company,
    period: request.period,
    question: request.question,
    evidence: "供应商口头承诺下季度回款 2,000,000 美分。"
  };
  const spy = createSpy();
  const tool = toolWith({ studyBusinessQuestion: spy });

  const forged = await tool.execute({ request: evidenceOnly }, { prompt: promptFor(request) });
  assert.equal(forged.ok, false);
  assert.equal(forged.code, "UNGROUNDED_EVIDENCE");
  assert.equal(spy.calls.length, 0);

  const grounded = await tool.execute({ request: evidenceOnly }, { prompt: "补充材料：" + evidenceOnly.evidence });
  assert.equal(grounded.ok, true);
  assert.equal(spy.calls.length, 1);
  assert.equal(spy.calls[0].input.evidence, evidenceOnly.evidence);
});

test("runtime-owned consent and research identity fields are rejected", async () => {
  const request = requestFixture();
  const tool = toolWith();
  const prompt = promptFor(request);

  for (const [field, value] of [
    ["modelConsent", true],
    ["researchId", "00000000-0000-4000-8000-000000000000"],
    ["expectedRevision", 0]
  ]) {
    await assert.rejects(
      () => tool.execute({ request: { ...structuredClone(request), [field]: value } }, { prompt }),
      /owned by the runtime/
    );
  }
  await assert.rejects(
    () => tool.execute({ request: structuredClone(request), extra: true }, { prompt }),
    /unknown tool arg: extra/
  );
});

test("missing research service fails closed with BUSINESS_RESEARCH_UNAVAILABLE", async () => {
  const request = requestFixture();
  const tool = createOperatingResearchTool({
    studyBusinessQuestion: null,
    validateResearchRequest,
    researchSchemas
  });

  const result = await tool.execute({ request }, { prompt: promptFor(request) });

  assert.equal(result.ok, false);
  assert.equal(result.code, "BUSINESS_RESEARCH_UNAVAILABLE");
});

test("invalid research input returns structured validation errors", async () => {
  const request = { company: "Synthetic Inference", period: "2026-09-30", question: "" };
  const tool = toolWith();

  const result = await tool.execute({ request }, { prompt: JSON.stringify(request) });

  assert.equal(result.ok, false);
  assert.equal(result.code, "INVALID_RESEARCH_INPUT");
  assert.ok(Array.isArray(result.errors) && result.errors.length > 0);
});

test("an aborted runtime signal stops before the research service runs", async () => {
  const request = requestFixture();
  const spy = createSpy();
  const tool = toolWith({ studyBusinessQuestion: spy });
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () => tool.execute({ request }, { prompt: promptFor(request), signal: controller.signal }),
    /abort/i
  );
  assert.equal(spy.calls.length, 0);
});

test("a ledger submitted earlier in the same principal session can be reused, but not invented or shared", async () => {
  const ledger = { currency: "USD", periodEnd: "2026-09-30", capacity: { capacityHours: 100, committedPaymentCents: 5000, sellingPricePerHourCents: 120, variableCostPerHourCents: 20, signedDemandHours: 35, paymentDueOn: "2026-10-05" } };
  const ledgerStore = new Map();
  const executions = [];
  const tool = createOperatingResearchTool({
    ledgerStore,
    studyBusinessQuestion: async input => { executions.push(input); return { ok: true, answer: "ok" }; },
    validateResearchRequest,
    researchSchemas
  });
  const context = { prompt: "first " + JSON.stringify({ company: "A", period: "2026-09-30", question: "q", operatingData: ledger }), sessionId: "s1", principal: "alice" };
  const first = await tool.execute({ request: { company: "A", period: "2026-09-30", question: "q", operatingData: ledger } }, context);
  assert.equal(first.ok, true);
  const reuse = await tool.execute({ request: { company: "A", period: "2026-09-30", question: "q2", operatingData: ledger } }, { ...context, prompt: "q2" });
  assert.equal(reuse.ok, true, "a previously submitted ledger is reusable in the same session");
  const otherSession = await tool.execute({ request: { company: "A", period: "2026-09-30", question: "q3", operatingData: ledger } }, { ...context, sessionId: "s2", prompt: "q3" });
  assert.equal(otherSession.code, "UNGROUNDED_OPERATING_DATA", "another session cannot borrow the ledger");
  const otherPrincipal = await tool.execute({ request: { company: "A", period: "2026-09-30", question: "q4", operatingData: ledger } }, { ...context, principal: "bob", prompt: "q4" });
  assert.equal(otherPrincipal.code, "UNGROUNDED_OPERATING_DATA", "another principal cannot borrow the ledger");
  const tampered = { ...ledger, capacity: { ...ledger.capacity, committedPaymentCents: 9999 } };
  const modified = await tool.execute({ request: { company: "A", period: "2026-09-30", question: "q5", operatingData: tampered } }, { ...context, prompt: "q5" });
  assert.equal(modified.code, "UNGROUNDED_OPERATING_DATA", "a modified ledger is not the submitted one");
});
