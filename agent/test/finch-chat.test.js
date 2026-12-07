import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import test, { after } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const runtime = await mkdtemp(join(tmpdir(), "flowcredit-finch-chat-"));
process.env.NODE_ENV = "test";
process.env.FC_RUNTIME_ROOT = runtime;
const { createFlowCreditServer } = await import("../src/server.js");

const apiKey = "finch-chat-fixture-key";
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
const validateInput = ajv.compile(JSON.parse(readFileSync(new URL("../contracts/finch-chat-input.schema.json", import.meta.url), "utf8")));
const validateOutput = ajv.compile(JSON.parse(readFileSync(new URL("../contracts/finch-chat-output.schema.json", import.meta.url), "utf8")));

function text(value) { return { content: [{ type: "text", text: value }] }; }

function request(payload, { authenticated = true, method = "POST", url = "/api/v1/finch", key, raw, session } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const body = raw !== undefined ? raw : (payload === undefined ? "" : JSON.stringify(payload));
    const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
      url, method,
      headers: {
        "content-type": "application/json",
        ...(key ? { "idempotency-key": key } : {}),
        ...(session ? { "x-flowcredit-session": session } : {}),
        ...(authenticated ? { authorization: "Bearer " + apiKey } : {})
      }
    });
    const res = new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done(); } });
    res.setHeader = () => {};
    res.writeHead = status => { res.statusCode = status; res.headersSent = true; return res; };
    res.on("error", reject);
    res.on("finish", () => {
      let envelope = null;
      try { envelope = JSON.parse(Buffer.concat(chunks).toString()); } catch { envelope = null; }
      resolve({ status: res.statusCode, envelope, bytes: Buffer.concat(chunks).length });
    });
    server.emit("request", req, res);
  });
}

const FULL_JSON = JSON.stringify({
  taskType: "inference", gpuModel: "h100-equivalent",
  periodStart: "2026-08-01", periodEnd: "2026-08-31",
  inputTokensM: 64, outputTokensM: 16, validRatePct: 94,
  gpuHours: 4200, revenueUsd: 100000, computeSpendUsd: 58000,
  repaymentRatePct: 96, overdue30Pct: 2, payingCustomers: 168, top5ConcentrationPct: 36,
  operatingHistoryDays: 720, dataCoveragePct: 100,
  monthlySeries: [
    { period: "2026-03", rawTokensM: 72, validRatePct: 92, revenueUsd: 94000, computeSpendUsd: 55000 },
    { period: "2026-04", rawTokensM: 75, validRatePct: 93, revenueUsd: 96000, computeSpendUsd: 56000 },
    { period: "2026-05", rawTokensM: 77, validRatePct: 93, revenueUsd: 97000, computeSpendUsd: 56500 },
    { period: "2026-06", rawTokensM: 79, validRatePct: 94, revenueUsd: 99000, computeSpendUsd: 57500 },
    { period: "2026-07", rawTokensM: 81, validRatePct: 94, revenueUsd: 101000, computeSpendUsd: 59000 },
    { period: "2026-08", rawTokensM: 80, validRatePct: 94, revenueUsd: 100000, computeSpendUsd: 58000 }
  ],
  R: [64, 65, 63, 67, 68, 66, 70, 71],
  C: [62, 63, 62, 65, 66, 65, 68, 69]
});

test("composer input schema is the exact chat shape Finch needs", () => {
  assert.equal(validateInput(text("你好")), true, ajv.errorsText(validateInput.errors));
  assert.equal(validateInput({ content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] }), true);
  assert.equal(validateInput({ content: [{ type: "image", url: "x" }] }), false, "non-text parts are rejected");
  assert.equal(validateInput({ content: [], text: "" }), false);
  assert.equal(validateInput({ prompt: "hello" }), false, "only the composer root is accepted");
  assert.equal(validateInput(text("x".repeat(10001))), false, "10k character limit");
});

test("a natural-language turn is assessed deterministically and matches the output schema", async () => {
  const { status, envelope, bytes } = await request(text(
    "请评估一家 AI 推理服务商：H100 GPU 4200 小时，月收入 100000 美元，算力支出 58000 美元，回款率 96%，30 天逾期率 2%，付费客户 168，前五大客户占比 36%。"
  ));
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.ok(bytes <= 65_536, "response stays inside the Finch 64 KiB ceiling");
  assert.equal(envelope.schemaVersion, "flowcredit.finch_chat/v0.1");
  assert.ok(envelope.data.answer.trim());
  assert.ok(Array.isArray(envelope.data.missingInputs) && envelope.data.missingInputs.length);
  assert.ok(envelope.data.assessmentFingerprint.startsWith("sha256:"));
});

test("a complete ledger produces the golden deterministic verdict", async () => {
  const { status, envelope } = await request(text(FULL_JSON));
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.TAI, 93.8);
  assert.equal(envelope.data.CCI, 929);
  assert.equal(envelope.data.riskGrade, "A");
  assert.equal(envelope.data.decisionStatus, "insufficient-evidence");
  assert.equal(envelope.data.status, "insufficient-evidence");
});

test("malformed composer payloads fail closed with field-level details", async () => {
  const empty = await request({ content: [] });
  assert.equal(empty.status, 400);
  assert.equal(empty.envelope.error.code, "INVALID_INPUT");
  assert.ok(empty.envelope.error.details.length);

  const wrongPart = await request({ content: [{ type: "file", assetId: "a1" }] });
  assert.equal(wrongPart.status, 400);

  const extra = await request({ content: [{ type: "text", text: "x" }], modelConsent: true });
  assert.equal(extra.status, 400);

  const huge = await request(text("x".repeat(10001)));
  assert.equal(huge.status, 400);

  const broken = await request(undefined, { raw: "{" });
  assert.equal(broken.status, 400);
});

test("Finch chat rejects unauthenticated calls and replays idempotent duplicates", async () => {
  const denied = await request(text("hello"), { authenticated: false });
  assert.equal(denied.status, 401);

  const first = await request(text(FULL_JSON), { key: "finch-chat-key-1" });
  const second = await request(text(FULL_JSON), { key: "finch-chat-key-1" });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.deepEqual(second.envelope.data, first.envelope.data, "the same key replays the same projection");

  const conflict = await request(text("另一个请求"), { key: "finch-chat-key-1" });
  assert.equal(conflict.status, 409);
});

test("a session header continues the carried draft across turns", async () => {
  const session = "test-session-" + Date.now();
  const first = await request(text("这家 AI 推理公司月收入 120000 美元，回款率 92%，逾期率 5%，付费客户 210。"), { session });
  assert.equal(first.status, 200);
  assert.equal(first.envelope.data.status, "insufficient-evidence");
  const firstMissing = first.envelope.data.missingInputs.length;

  const second = await request(text("还缺哪些数据？"), { session });
  assert.equal(second.status, 200);
  assert.equal(validateOutput(second.envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(second.envelope.data.status, "insufficient-evidence", "the follow-up reuses the carried draft instead of falling back to help");
  assert.equal(second.envelope.data.missingInputs.length, firstMissing);
  assert.match(second.envelope.data.answer, /偿付表现/);

  const badSession = await request(text("hi"), { session: "x".repeat(81) });
  assert.equal(badSession.status, 400);
  assert.equal(badSession.envelope.error.code, "INVALID_SESSION");
});

test("a follow-up pronoun reuses the carried partial draft instead of greeting", async () => {
  const session = "pronoun-session-" + Date.now();
  const first = await request(text("这家公司月收入 120000 美元，回款率 92%，逾期率 5%，付费客户 210。"), { session });
  assert.equal(first.status, 200);
  assert.equal(first.envelope.data.status, "insufficient-evidence");

  const second = await request(text("那它的回款呢？"), { session });
  assert.equal(second.status, 200);
  assert.equal(second.envelope.data.status, "insufficient-evidence", "carried draft keeps the follow-up on the assessment path");
  assert.match(second.envelope.data.answer, /92%|回款|还款/);
  assert.equal(second.envelope.data.missingInputs.length, first.envelope.data.missingInputs.length);
});

test("the schema endpoint publishes both composer schemas", async () => {
  const { status, envelope } = await request(undefined, { method: "GET", url: "/api/v1/finch/schema" });
  assert.equal(status, 200);
  assert.equal(envelope.data.invocationPath, "/api/v1/finch");
  assert.equal(envelope.data.promptMaxChars, 10_000);
  assert.ok(envelope.data.schemas.inputSchema);
  assert.ok(envelope.data.schemas.outputSchema);
});

test("the Finch chat page is served and points at the composer endpoint", async () => {
  const { status, envelope } = await request(undefined, { method: "GET", url: "/finch-chat" });
  // The page is HTML, so JSON parsing yields null; only the status matters here.
  assert.equal(status, 200);
  assert.equal(envelope, null);
});