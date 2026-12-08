import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import test, { after } from "node:test";

const runtime = await mkdtemp(join(tmpdir(), "flowcredit-workflows-api-"));
process.env.NODE_ENV = "test";
process.env.FC_RUNTIME_ROOT = runtime;
const { createFlowCreditServer } = await import("../src/server.js");

const apiKey = "workflow-api-fixture-key";
const secEdgar = {
  lookupPublicCompany: async ({ query }) => {
    if (!String(query).toUpperCase().includes("CRWV") && !String(query).toUpperCase().includes("COREWEAVE")) {
      return { ok: false, message: "company not found" };
    }
    return {
      ok: true,
      company: { name: "CoreWeave", ticker: "CRWV", cik: 1769628 },
      facts: [
        { field: "revenueUsd", label: "Revenue", value: 3_600_000_000, unit: "USD", periodEnd: "2026-09-30", filed: "2026-11-05", form: "10-Q" },
        { field: "cashUsd", label: "Cash", value: 4_122_000_000, unit: "USD", periodEnd: "2026-09-30", filed: "2026-11-05", form: "10-Q" }
      ],
      sources: []
    };
  }
};

const server = createFlowCreditServer({
  env: { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey, NODE_ENV: "test" },
  secEdgarConnector: secEdgar
});
after(async () => {
  await server.drainLogs();
  await rm(runtime, { recursive: true, force: true });
});

function request(url, { method = "POST", body = null, authenticated = true } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const raw = body == null ? "" : JSON.stringify(body);
    const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), {
      url, method,
      headers: {
        "content-type": "application/json",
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
      resolve({ status: res.statusCode, envelope });
    });
    server.emit("request", req, res);
  });
}

test("workflow catalog is public and lists the frozen workflows", async () => {
  const { status, envelope } = await request("/api/v1/workflows", { method: "GET", authenticated: false });
  assert.equal(status, 200);
  assert.equal(envelope.ok, true);
  assert.deepEqual(envelope.data.workflows.map(item => item.id), [
    "company-quick-assessment", "public-company-deep-dive", "full-credit-assessment", "quant-research", "prediction-referee", "data-health"
  ]);
});

test("workflow execution requires Bearer auth and runs the deterministic company workflow", async () => {
  const denied = await request("/api/v1/workflows/company-quick-assessment", {
    body: { company: "CRWV" }, authenticated: false
  });
  assert.equal(denied.status, 401);

  const ok = await request("/api/v1/workflows/company-quick-assessment", { body: { company: "CRWV" } });
  assert.equal(ok.status, 200);
  assert.equal(ok.envelope.ok, true);
  assert.equal(ok.envelope.data.workflow, "company-quick-assessment");
  assert.equal(ok.envelope.data.tool, "assess_public_company");
  assert.match(ok.envelope.data.answer, /自动发现/);
});

test("full-credit-assessment runs through the workflow API", async () => {
  const { status, envelope } = await request("/api/v1/workflows/full-credit-assessment", {
    body: { prompt: "月收入 100000 美元，回款率 96%，付费客户 168 家" }
  });
  assert.equal(status, 200);
  assert.equal(envelope.ok, true);
  assert.equal(envelope.data.workflow, "full-credit-assessment");
  assert.match(envelope.data.answer, /初步风险评估/);
});

test("unknown workflow returns 404 with a coded error", async () => {
  const { status, envelope } = await request("/api/v1/workflows/nope", { body: {} });
  assert.equal(status, 404);
  assert.equal(envelope.ok, false);
  assert.equal(envelope.error.code, "WORKFLOW_NOT_FOUND");
});
