import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import test, { after } from "node:test";

const runtime = await mkdtemp(join(tmpdir(), "flowcredit-public-demo-"));
process.env.NODE_ENV = "test";
process.env.FC_RUNTIME_ROOT = runtime;
const { createFlowCreditServer } = await import("../src/server.js");

const apiKey = "public-demo-fixture-key";
const servers = [];

function makeServer(env = {}) {
  const server = createFlowCreditServer({
    env: {
      AUTH_ENABLED: "true",
      FLOWCREDIT_API_KEY: apiKey,
      PUBLIC_DEMO_ENABLED: "true",
      NODE_ENV: "test",
      ...env
    },
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) }
  });
  servers.push(server);
  return server;
}

after(async () => {
  for (const server of servers) await server.drainLogs();
  await rm(runtime, { recursive: true, force: true });
});

function text(value) { return { content: [{ type: "text", text: value }] }; }

function request(server, payload, { url = "/api/web/finch", headers = {}, body = undefined, ip = "203.0.113.10" } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const raw = body !== undefined ? body : JSON.stringify(payload);
    const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), {
      url,
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      socket: { remoteAddress: ip }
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

test("public demo is a same-origin deterministic endpoint and does not trust model headers", async () => {
  const server = makeServer();
  const result = await request(server, text("你好"), {
    headers: {
      "x-flowcredit-model-consent": "true",
      "x-flowcredit-model-required": "true"
    }
  });
  assert.equal(result.status, 200);
  assert.equal(result.envelope.ok, true);
  assert.equal(result.envelope.data.status, "small-talk");
  assert.notEqual(result.envelope.data.modelUsed, true, "public demo must never invoke the model");
});

test("the authenticated Finch endpoint still rejects anonymous calls", async () => {
  const server = makeServer();
  const result = await request(server, text("你好"), { url: "/api/v1/finch" });
  assert.equal(result.status, 401);
  assert.equal(result.envelope.error.code, "UNAUTHORIZED");
});

test("public demo is rate limited per client and reports 429", async () => {
  const server = makeServer({ PUBLIC_DEMO_MAX_REQUESTS: "2", PUBLIC_DEMO_DAILY_MAX: "10" });
  const first = await request(server, text("你好"), { ip: "203.0.113.21" });
  const second = await request(server, text("你好"), { ip: "203.0.113.21" });
  const third = await request(server, text("你好"), { ip: "203.0.113.21" });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(third.status, 429);
  assert.equal(third.envelope.error.code, "RATE_LIMIT_EXCEEDED");
});

test("public demo stays closed in production unless explicitly enabled", async () => {
  const server = makeServer({ PUBLIC_DEMO_ENABLED: "false", NODE_ENV: "production" });
  const result = await request(server, text("你好"));
  assert.equal(result.status, 404);
  assert.equal(result.envelope.error.code, "NOT_FOUND");
});
