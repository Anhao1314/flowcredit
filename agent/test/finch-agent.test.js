import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import test, { after } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const runtime = await mkdtemp(join(tmpdir(), "flowcredit-finch-agent-"));
process.env.NODE_ENV = "test";
process.env.FC_RUNTIME_ROOT = runtime;
const { createFlowCreditServer } = await import("../src/server.js");

const apiKey = "finch-agent-fixture-key";
const riskAssistant = {
  async askRisk({ prompt, modelConsent, sessionId }) {
    return {
      ok: true, harnessStatus: "ok", model: modelConsent ? "deepseek-chat" : null,
      modelUsed: modelConsent === true,
      answer: "模型编排回答：" + prompt,
      steps: 1,
      sessionId,
      toolCalls: [{
        name: "assess_prompt", ok: true,
        result: {
          TAI: 93.8, CCI: 929, riskGrade: "A", decisionStatus: "insufficient-evidence",
          readinessStatus: "limited", missingInputs: ["monthlySeries"],
          requiredActions: [{ message: "补充月度序列" }],
          authoritative: { inputFingerprint: "sha256:input", assessmentFingerprint: "sha256:assessment" }
        }
      }],
      assessmentTask: { status: "completed" }
    };
  },
  async askRiskStream({ prompt, modelConsent, sessionId, onEvent }) {
    const result = await this.askRisk({ prompt, modelConsent, sessionId });
    onEvent({ type: "thinking", text: "流式思考" });
    onEvent({ type: "delta", text: "流式" });
    onEvent({ type: "done", result });
    return result;
  }
};

const server = createFlowCreditServer({
  env: { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey },
  secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) },
  riskAgentClient: { configured: () => true, model: "deepseek-chat" },
  riskAssistant
});
after(async () => {
  await server.drainLogs();
  await rm(runtime, { recursive: true, force: true });
});

const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
addFormats(ajv);
const validateOutput = ajv.compile(JSON.parse(readFileSync(new URL("../contracts/finch-chat-output.schema.json", import.meta.url), "utf8")));

function requestOn(target, prompt, { modelConsent = true, modelRequired = true, session = "agent-session" } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const body = JSON.stringify({ content: [{ type: "text", text: prompt }] });
    const req = Object.assign(Readable.from([Buffer.from(body)]), {
      url: "/api/v1/finch", method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + apiKey,
        "x-flowcredit-session": session,
        "x-flowcredit-model-consent": String(modelConsent),
        "x-flowcredit-model-required": String(modelRequired)
      }
    });
    const res = new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done(); } });
    res.setHeader = () => {};
    res.writeHead = status => { res.statusCode = status; res.headersSent = true; return res; };
    res.on("error", reject);
    res.on("finish", () => {
      try { resolve({ status: res.statusCode, envelope: JSON.parse(Buffer.concat(chunks).toString()) }); }
      catch (error) { reject(error); }
    });
    target.emit("request", req, res);
  });
}

function request(prompt, options) { return requestOn(server, prompt, options); }

function streamRequest(prompt) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const body = JSON.stringify({ content: [{ type: "text", text: prompt }] });
    const req = Object.assign(Readable.from([Buffer.from(body)]), {
      url: "/api/v1/finch/stream", method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + apiKey,
        "x-flowcredit-session": "stream-session",
        "x-flowcredit-model-consent": "true",
        "x-flowcredit-model-required": "true"
      }
    });
    const res = new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done(); } });
    res.setHeader = () => {};
    res.writeHead = status => { res.statusCode = status; res.headersSent = true; return res; };
    res.on("error", reject);
    res.on("finish", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }));
    server.emit("request", req, res);
  });
}

test("model consent routes the composer turn through the agent loop", async () => {
  const { status, envelope } = await request("这家公司怎么样");
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.modelUsed, true);
  assert.equal(envelope.data.model, "deepseek-chat");
  assert.match(envelope.data.answer, /模型编排回答/);
  assert.equal(envelope.data.status, "assessed");
  assert.equal(envelope.data.TAI, 93.8);
  assert.equal(envelope.data.CCI, 929);
  assert.equal(envelope.data.riskGrade, "A");
  assert.equal(envelope.data.assessmentFingerprint, "sha256:assessment");
});

test("without model consent the same prompt stays on the deterministic path", async () => {
  const { status, envelope } = await request("这家公司怎么样", { modelConsent: false });
  assert.equal(status, 200);
  assert.equal(validateOutput(envelope), true, ajv.errorsText(validateOutput.errors));
  assert.equal(envelope.data.modelUsed, false);
  assert.doesNotMatch(envelope.data.answer, /模型编排回答/);
});

test("model-required refuses to fall back when DeepSeek is not configured", async () => {
  const strict = createFlowCreditServer({
    env: { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey },
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) },
    riskAgentClient: { configured: () => false },
    riskAssistant
  });
  const { status, envelope } = await requestOn(strict, "这家公司怎么样", { modelRequired: true });
  assert.equal(status, 503);
  assert.match(envelope.error.message, /未配置|不可用/);
  await strict.drainLogs();
});

test("model-required refuses a deterministic fallback even when a model name is present", async () => {
  const fallbackAssistant = {
    async askRisk({ prompt, sessionId }) {
      return {
        ok: true, harnessStatus: "unavailable", code: "MODEL_ERROR",
        model: "deepseek-chat", modelUsed: false,
        answer: "deterministic fallback: " + prompt, toolCalls: [], steps: 0,
        sessionId, assessmentTask: { status: "failed" }
      };
    },
    async askRiskStream() { throw new Error("not used"); }
  };
  const strict = createFlowCreditServer({
    env: { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey },
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) },
    riskAgentClient: { configured: () => true, model: "deepseek-chat" },
    riskAssistant: fallbackAssistant
  });
  const { status, envelope } = await requestOn(strict, "这家公司怎么样", { modelRequired: true });
  assert.equal(status, 503);
  assert.match(envelope.error.message, /没有发生|回退/);
  await strict.drainLogs();
});

test("the composer stream forwards thinking/delta/done events", async () => {
  const { status, text } = await streamRequest("这家公司怎么样");
  assert.equal(status, 200);
  assert.match(text, /"type":"thinking"/);
  assert.match(text, /"type":"delta"/);
  assert.match(text, /"type":"done"/);
  assert.match(text, /流式/);
});