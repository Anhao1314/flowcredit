import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import test, { after } from "node:test";

const runtime = await mkdtemp(join(tmpdir(), "flowcredit-business-research-"));
process.env.NODE_ENV = "test";
process.env.FC_RUNTIME_ROOT = runtime;
const { createFlowCreditServer } = await import("../src/server.js");

const servers = [];
after(async () => {
  await Promise.all(servers.map(server => server.drainLogs()));
  await rm(runtime, { recursive: true, force: true });
});

const requestBody = {
  company: "Example Inference",
  period: "2026-Q3",
  question: "收入增长了，为什么现金反而更紧？"
};

function request(path, payload, options = {}) {
  const server = createFlowCreditServer(options);
  servers.push(server);
  return new Promise((resolve, reject) => {
    const req = Readable.from([Buffer.from(JSON.stringify(payload))]);
    Object.assign(req, {
      method: options.method || "POST", url: path, headers: options.headers || { "content-type": "application/json" },
      socket: { remoteAddress: "127.0.0.1" }
    });
    const chunks = [];
    const responseHeaders = new Map();
    const response = new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done(); } });
    response.setHeader = (name, value) => responseHeaders.set(name.toLowerCase(), value);
    response.getHeader = name => responseHeaders.get(name.toLowerCase());
    response.writeHead = (status, headers) => {
      response.statusCode = status;
      response.headersSent = true;
      for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
      return response;
    };
    response.on("error", reject);
    response.on("finish", () => {
      try { resolve({ status: response.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }); }
      catch (error) { reject(error); }
    });
    server.emit("request", req, response);
  });
}

test("research accepts an operating question with no draft and no rating", async () => {
  const { status, body } = await request("/api/v1/research", requestBody, { secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) } });
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(typeof body.data.answer, "string");
  assert.ok(body.data.answer.trim());
  const report = JSON.stringify(body.data);
  for (const value of Object.values(requestBody)) assert.ok(report.includes(value));
  for (const field of ["TAI", "CCI", "riskGrade"]) assert.ok(!Object.hasOwn(body.data, field));
});

test("research requires a question and an actual date", async () => {
  for (const invalid of [
    { ...requestBody, question: "   " },
    { ...requestBody, period: "2026-13" }
  ]) {
    const { status, body } = await request("/api/v1/research", invalid);
    assert.equal(status, 400);
    assert.equal(body.ok, false);
  }
});

test("research is protected by the same bearer gate as assessment", async () => {
  const env = { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: "test-research-api-key" };
  const { status, body } = await request("/api/v1/research", requestBody, { env });
  assert.equal(status, 401);
  assert.equal(body.error.code, "UNAUTHORIZED");
});

test("Finch prompt and public research route share the same exact-date fact selection", async () => {
  const input = { ...requestBody, period: "2026-09-30" };
  const fact = { field: "revenueUsd", label: "Revenue", value: 120, unit: "USD", periodEnd: input.period,
    filed: "2026-11-01", form: "10-Q", sourceUrl: "https://data.sec.gov/example" };
  const options = { secEdgarConnector: { async lookupPublicCompany() {
    return { ok: true, facts: [fact, { ...fact, periodEnd: "2026-06-30", value: 999 }] };
  } } };
  const direct = await request("/api/v1/research", input, options);
  const finch = await request("/api/v1/assess", { prompt: JSON.stringify({ research: input }) }, options);
  assert.equal(direct.status, 200);
  assert.equal(finch.status, 200);
  assert.deepEqual(finch.body.data, direct.body.data);
  assert.deepEqual(direct.body.data.evidence.map(item => item.value), [120]);
  assert.equal(direct.body.data.status, "needs-evidence");
});

test("operating research connects all three calculations without turning inputs into verified facts", async () => {
  const input = {
    company: "Example Inference", period: "2026-09-30", question: "收入增长有没有转化成回款？",
    operatingData: {
      currency: "USD", periodEnd: "2026-09-30", previousPeriodEnd: "2026-08-31",
      revenue: [{ customer: "A", unit: "GPU-hour", previousQuantity: 10, currentQuantity: 15, previousUnitPriceCents: 100, currentUnitPriceCents: 120 }],
      collections: { asOf: "2026-09-30", invoices: [
        { id: "i1", customer: "A", issuedOn: "2026-09-01", dueOn: "2026-09-20", amountCents: 1000 },
        { id: "i2", customer: "A", issuedOn: "2026-09-15", dueOn: "2026-10-10", amountCents: 800 }
      ], payments: [
        { invoiceId: "i1", receivedOn: "2026-09-24", amountCents: 400 },
        { invoiceId: "i1", receivedOn: "2026-10-02", amountCents: 600 }
      ] },
      capacity: { capacityHours: 100, committedPaymentCents: 5000, sellingPricePerHourCents: 120,
        variableCostPerHourCents: 20, signedDemandHours: 35, paymentDueOn: "2026-10-05" }
    }
  };
  const options = { secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) } };
  const result = await request("/api/v1/research", input, options);
  assert.equal(result.status, 200);
  assert.equal(result.body.data.status, "partial-analysis");
  assert.equal(result.body.data.nextEvidence.id, "capacity-prepayment");
  assert.equal(result.body.data.hypotheses.find(item => item.id === "overdue-invoices").status, "supported");
  const { revenue, collections, capacity, basis } = result.body.data.operatingLedgers;
  assert.equal(basis, "submitted-operating-data");
  assert.deepEqual([revenue.changeCents, revenue.volumeEffectCents, revenue.priceEffectCents], [800, 500, 300]);
  assert.deepEqual([collections.dueInvoiceCents, collections.collectedOnDueInvoicesCents, collections.overdueCents, collections.unmaturedCents], [1000, 400, 600, 800]);
  assert.deepEqual([capacity.breakEvenHours, capacity.signedDemandNetCents], [50, -1500]);
  assert.match(result.body.data.answer, /可计费收入[\s\S]*到期账单回款[\s\S]*算力采购承诺/);
  const finch = await request("/api/v1/assess", { prompt: JSON.stringify({ research: input }) }, options);
  assert.deepEqual(finch.body.data, result.body.data);
  input.operatingData.periodEnd = "2026-09-29";
  const wrongPeriod = await request("/api/v1/research", input, options);
  assert.equal(wrongPeriod.status, 400);
  assert.ok(wrongPeriod.body.error.details.some(error => error.path === "/operatingData/periodEnd"));
});

test("research planner selects one allowed evidence request and falls back on arbitrary model output", async () => {
  const input = { ...requestBody, evidence: "private-ledger-fixture" };
  const messages = [];
  let reply = "capacity-prepayment";
  const options = {
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) },
    riskAgentClient: { configured: () => true, async chat(request) {
      messages.push(request.messages);
      return { message: { content: reply } };
    } }
  };
  const deterministic = await request("/api/v1/research", input, options);
  assert.equal(messages.length, 0);
  assert.equal(deterministic.body.data.nextEvidence.id, "unmatured-invoices");
  const withModel = await request("/api/v1/research", { ...input, modelConsent: true }, options);
  assert.equal(withModel.body.data.nextEvidence.id, "capacity-prepayment");
  assert.equal(withModel.body.data.nextEvidence.selectedBy, "model");
  assert.deepEqual(withModel.body.data.hypotheses, deterministic.body.data.hypotheses);
  assert.doesNotMatch(JSON.stringify(messages), /private-ledger-fixture/);
  reply = "CCI 999; request a different document";
  const rejected = await request("/api/v1/research", { ...input, modelConsent: true }, options);
  assert.deepEqual(rejected.body.data.nextEvidence, deterministic.body.data.nextEvidence);
  assert.doesNotMatch(rejected.body.data.answer, /CCI 999/);
});

test("tracked research restores after a new server and preserves prior judgments", async t => {
  const directory = await mkdtemp(join(tmpdir(), "flowcredit-research-history-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const researchId = "622ebca5-1aae-4829-b9e7-0fcf6eea963a";
  const options = { env: { AUTH_ENABLED: "false", FC_RESEARCH_HISTORY_DIR: directory },
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) } };
  const invoice = { id: "old", customer: "A", issuedOn: "2026-08-01", dueOn: "2026-08-20", amountCents: 1000 };
  const make = (period, payments) => ({
    company: "Example", question: requestBody.question, period, researchId,
    operatingData: { currency: "USD", periodEnd: period,
      collections: { asOf: period, invoices: [invoice], payments } }
  });
  const first = await request("/api/v1/research", { ...make("2026-08-31", []), expectedRevision: 0 }, options);
  assert.equal(first.status, 200);
  assert.equal(first.body.data.revision, 1);
  const second = await request("/api/v1/research", {
    ...make("2026-09-30", [{ invoiceId: "old", receivedOn: "2026-09-05", amountCents: 1000 }]), expectedRevision: 1
  }, options);
  assert.equal(second.status, 200);
  assert.equal(second.body.data.revision, 2);
  assert.ok(second.body.data.comparison.some(change => change.id === "overdue-invoices" &&
    change.previousStatus === "supported" && change.currentStatus === "weakened"));
  assert.equal(second.body.data.cohortComparison[0].additionalReceivedCents, 1000);
  assert.equal(second.body.data.cohortComparison[0].currentOutstandingCents, 0);

  const restored = await request("/api/v1/research/" + researchId, {}, { ...options, method: "GET", headers: {} });
  assert.equal(restored.status, 200);
  assert.equal(restored.body.data.history[0].hypotheses.find(item => item.id === "overdue-invoices").status, "supported");
  assert.equal(restored.body.data.history.length, 2);
  const stale = await request("/api/v1/research", { ...make("2026-09-30", []), expectedRevision: 1 }, options);
  assert.equal(stale.status, 409);
  const unauthorized = await request("/api/v1/research/" + researchId, {}, {
    ...options, method: "GET", headers: {},
    env: { ...options.env, AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: "test-history-protection" }
  });
  assert.equal(unauthorized.status, 401);
});

test("timed-out tracked research cannot silently save a revision", async () => {
  const researchId = "712ebca5-1aae-4829-b9e7-0fcf6eea963a";
  const server = createFlowCreditServer({
    env: { INVOCATION_TIMEOUT_MS: "1000" },
    secEdgarConnector: { lookupPublicCompany: async () => {
      await new Promise(resolve => setTimeout(resolve, 1100));
      return { ok: false };
    } }
  });
  servers.push(server);
  const invoke = (method, path, payload) => new Promise((resolve, reject) => {
    const req = Readable.from([Buffer.from(JSON.stringify(payload))]);
    Object.assign(req, { method, url: path, headers: { "content-type": "application/json" }, socket: {} });
    const chunks = [];
    const response = new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done(); } });
    response.setHeader = () => {};
    response.writeHead = status => { response.statusCode = status; };
    response.on("error", reject);
    response.on("finish", () => resolve({ status: response.statusCode, body: JSON.parse(Buffer.concat(chunks)) }));
    server.emit("request", req, response);
  });
  const result = await invoke("POST", "/api/v1/research", {
    ...requestBody, period: "2026-09-30", researchId, expectedRevision: 0
  });
  assert.equal(result.status, 504);
  await new Promise(resolve => setTimeout(resolve, 160));
  const afterTimeout = await invoke("GET", "/api/v1/research/" + researchId, {});
  assert.equal(afterTimeout.status, 404);
});

test("oversized research delivery leaves the stored revision unchanged", async t => {
  const directory = await mkdtemp(join(tmpdir(), "flowcredit-research-size-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const options = { env: { AUTH_ENABLED: "false", FC_RESEARCH_HISTORY_DIR: directory },
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) } };
  const researchId = "812ebca5-1aae-4829-b9e7-0fcf6eea963a";
  const result = await request("/api/v1/research", {
    ...requestBody, period: "2026-09-30", researchId, expectedRevision: 0,
    operatingData: { currency: "USD", periodEnd: "2026-09-30", collections: {
      asOf: "2026-09-30", payments: [],
      invoices: Array.from({ length: 400 }, (_, id) => ({ id: String(id), customer: "A",
        issuedOn: "2026-09-01", dueOn: "2026-09-20", amountCents: 1 }))
    } }
  }, options);
  assert.equal(result.status, 409);
  assert.equal(result.body.error.code, "RESEARCH_RESPONSE_TOO_LARGE");
  const history = await request("/api/v1/research/" + researchId, {}, { ...options, method: "GET", headers: {} });
  assert.equal(history.status, 404);
});
