import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import test, { after } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const runtime = await mkdtemp(join(tmpdir(), "flowcredit-finch-research-"));
process.env.NODE_ENV = "test";
process.env.FC_RUNTIME_ROOT = runtime;
const { createFlowCreditServer } = await import("../src/server.js");

const apiKey = "finch-research-fixture-key";
const server = createFlowCreditServer({
  env: { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey },
  secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) }
});
after(async () => {
  await server.drainLogs();
  await rm(runtime, { recursive: true, force: true });
});

const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
addFormats(ajv);

function loadSchema(kind) {
  return ajv.compile(JSON.parse(readFileSync(new URL("../contracts/finch-research-" + kind + ".schema.json", import.meta.url), "utf8")));
}

const validateInputSchema = loadSchema("input");
const validateOutputSchema = loadSchema("output");

const minimal = { company: "Example Compute", period: "2026-08-31", question: "为什么收入增长时现金反而更紧？" };

function request(payload, authenticated = true, { method = "POST", url = "/api/v1/research", key } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const req = Object.assign(Readable.from(payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))]), {
      url, method,
      headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}), ...(authenticated ? { authorization: "Bearer " + apiKey } : {}) }
    });
    const res = new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done(); } });
    res.setHeader = () => {};
    res.writeHead = status => {
      res.statusCode = status;
      res.headersSent = true;
      return res;
    };
    res.on("error", reject);
    res.on("finish", () => {
      try { resolve({ status: res.statusCode, envelope: JSON.parse(Buffer.concat(chunks).toString()) }); }
      catch (error) { reject(error); }
    });
    server.emit("request", req, res);
  });
}

test("Finch research input preserves the direct request shape, rejects unexpected fields and validates model consent", () => {
  const validate = validateInputSchema;
  assert.equal(validate(minimal), true, ajv.errorsText(validate.errors));
  const listingFixture = JSON.parse(readFileSync(new URL("../contracts/finch-research-test-input.json", import.meta.url), "utf8"));
  assert.equal(validate(listingFixture), true, ajv.errorsText(validate.errors));
  const tracked = { ...minimal, modelConsent: false, researchId: "9118c72d-c2f0-4bc0-a0c8-a1891f54dcd6", expectedRevision: 0 };
  assert.equal(validate(tracked), true, ajv.errorsText(validate.errors));
  assert.equal(validate({ ...minimal, modelConsent: "false" }), false);
  assert.equal(validate({ ...minimal, CCI: 900 }), false);
  assert.equal(validate({ company: minimal.company, period: minimal.period }), false);
});

test("Finch research output validates an authenticated, real route response without manufacturing a grade", async () => {
  const validate = validateOutputSchema;
  const { status, envelope } = await request(minimal);
  assert.equal(status, 200);
  assert.equal(validate(envelope), true, ajv.errorsText(validate.errors));
  assert.equal(envelope.data.question, minimal.question);
  assert.equal(envelope.data.period, minimal.period);
  assert.ok(envelope.data.answer.trim());
  assert.equal(Object.hasOwn(envelope.data, "riskGrade"), false);
});

test("Finch research endpoint continues to enforce bearer authentication", async () => {
  const { status, envelope } = await request(minimal, false);
  assert.equal(status, 401);
  assert.equal(envelope.error.code, "UNAUTHORIZED");
});

test("tracked Finch research accepts a cash ledger and returns a schema-valid revision", async () => {
  const input = {
    ...minimal, researchId: "e92330aa-d56e-4450-abea-929065f2b0ac", expectedRevision: 0,
    operatingData: { currency: "USD", periodEnd: minimal.period, collections: {
      asOf: minimal.period, invoices: [{ id: "invoice-1", customer: "A", issuedOn: "2026-08-01", dueOn: "2026-08-21", amountCents: 1000 }],
      payments: [{ invoiceId: "invoice-1", receivedOn: "2026-08-30", amountCents: 400 }]
    } }
  };
  const validateInput = validateInputSchema;
  const validateOutput = validateOutputSchema;
  assert.equal(validateInput(input), true, ajv.errorsText(validateInput.errors));
  const { status, envelope } = await request(input);
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.revision, 1);
  assert.equal(envelope.data.researchId, input.researchId);
  assert.equal(envelope.data.operatingLedgers.collections.overdueCents, 600);
});


test("Finch research schemas are discoverable without a bearer key", async () => {
  const { status, envelope } = await request(undefined, false, { method: "GET", url: "/api/v1/research/schema" });
  assert.equal(status, 200);
  assert.equal(envelope.schemaVersion, "flowcredit.research-schema/v1");
  assert.equal(envelope.data.invocationPath, "/api/v1/research");
  for (const kind of ["input", "output"]) {
    const schema = JSON.parse(readFileSync(new URL("../contracts/finch-research-" + kind + ".schema.json", import.meta.url), "utf8"));
    assert.deepEqual(envelope.data.schemas[kind + "Schema"], schema);
  }
});

test("Finch tracked retry replays once and changed payload conflicts", async () => {
  const payload = { ...minimal, researchId: "c7a47468-7ee0-4ef3-bd87-0d84555f11bb", expectedRevision: 0 };
  const first = await request(payload, true, { key: "research-retry-fixture" });
  const again = await request(payload, true, { key: "research-retry-fixture" });
  assert.equal(first.status, 200);
  assert.equal(again.status, 200);
  assert.deepEqual(again.envelope.data, first.envelope.data);
  assert.equal(again.envelope.data.revision, 1);
  const changed = await request({ ...payload, question: "另一个问题" }, true, { key: "research-retry-fixture" });
  assert.equal(changed.status, 409);
  assert.equal(changed.envelope.error.code, "IDEMPOTENCY_CONFLICT");
});
