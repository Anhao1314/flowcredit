import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile, readdir } from "node:fs/promises";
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
const { finchBudgetPolicy } = await import("../src/llm/finch-budget.js");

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

function requestOn(target, prompt, { modelConsent = true, modelRequired = true, session = "agent-session",
  wireHeaders, url = "/api/v1/finch", content, method = "POST" } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const body = JSON.stringify({ content: content || [{ type: "text", text: prompt }] });
    const req = Object.assign(Readable.from([Buffer.from(body)]), {
      url, method,
      headers: wireHeaders || {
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

test("text-consent preview is authenticated, explicit, headerless and stateless", async () => {
  const line = "我同意将本次问题及必要研究上下文发送给 DeepSeek API。";
  const seen = [];
  const preview = createFlowCreditServer({
    env: { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey, FC_FINCH_TEXT_CONSENT_ENABLED: "true" },
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) },
    riskAgentClient: { configured: () => true, model: "deepseek-chat" },
    riskAssistant: { async askRisk(input) { seen.push(input); return riskAssistant.askRisk(input); } }
  });
  const headers = { "content-type": "application/json", authorization: "Bearer " + apiKey };
  try {
    for (const [prompt, extra, expected] of [
      ["这家公司怎么样", {}, 400],
      ["这家公司怎么样", { "x-flowcredit-model-consent": "true" }, 400],
      [line, {}, 400],
      ["引用：" + line + "\n研究问题", {}, 400],
      [line + "\n研究问题", { "x-flowcredit-session": "shared" }, 400],
      [line + "\n研究问题", { "idempotency-key": "shared" }, 400],
      [line + "\n研究问题", { authorization: "Bearer invalid" }, 401]
    ]) {
      assert.equal((await requestOn(preview, prompt, { wireHeaders: { ...headers, ...extra } })).status, expected);
    }
    assert.equal((await requestOn(preview, "", { wireHeaders: headers, content: [
      { type: "text", text: line }, { type: "text", text: "研究问题" }
    ] })).status, 400);
    assert.equal(seen.length, 0);
    const first = await requestOn(preview, line + "\r\n研究问题", { wireHeaders: headers });
    assert.equal(first.status, 200);
    assert.equal(validateOutput(first.envelope), true);
    assert.equal(first.envelope.data.modelUsed, true);
    assert.equal(seen[0].prompt, "研究问题");
    assert.equal(seen[0].modelConsent, true);
    assert.equal(seen[0].sessionId, null);
    assert.ok(seen[0].signal instanceof AbortSignal);
    const english = await requestOn(preview, "I consent to sending this request and necessary research context to the DeepSeek API.\nExplain revenue.", { wireHeaders: headers });
    assert.equal(english.status, 200);
    assert.equal(seen[1].prompt, "Explain revenue.");
    const demo = await requestOn(preview, line + "\n你好", { url: "/api/web/finch", wireHeaders: {
      "content-type": "application/json", "x-flowcredit-model-consent": "true"
    } });
    assert.equal(demo.status, 200);
    assert.equal(seen.length, 2);
  } finally { await preview.drainLogs(); }
});

test("text-consent mode cannot start without authentication", () => {
  assert.throws(() => createFlowCreditServer({ env: { AUTH_ENABLED: "false", FC_FINCH_TEXT_CONSENT_ENABLED: "true" } }),
    /requires AUTH_ENABLED=true/);
});

test("text-consent opt-in cannot silently fall back without a model", async () => {
  const unavailable = createFlowCreditServer({
    env: { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey, FC_FINCH_TEXT_CONSENT_ENABLED: "true" },
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) },
    riskAgentClient: { configured: () => false }, riskAssistant
  });
  try {
    const result = await requestOn(unavailable, "我同意将本次问题及必要研究上下文发送给 DeepSeek API。\n研究问题", {
      wireHeaders: { "content-type": "application/json", authorization: "Bearer " + apiKey }
    });
    assert.equal(result.status, 503);
  } finally { await unavailable.drainLogs(); }
});

test("Finch-only deployment rejects every legacy entry and routes actual model transport through the persistent budget", async t => {
  const directory = await mkdtemp(join(runtime, "budget-"));
  const env = { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey, FC_FINCH_TEXT_CONSENT_ENABLED: "true",
    FC_FINCH_RELEASE_ONLY: "true", FC_AGENT_MODEL: "deepseek-flash", DEEPSEEK_BASE_URL: "https://api.deepseek.com",
    DEEPSEEK_API_KEY: "synthetic-test-only", FC_FINCH_BUDGET_DIR: directory,
    FC_FINCH_BUDGET_MICROUSD: "143168", FC_FINCH_INPUT_RATE_MICROUSD: "1", FC_FINCH_OUTPUT_RATE_MICROUSD: "4" };
  await writeFile(join(directory, "policy.json"), JSON.stringify(finchBudgetPolicy(env)));
  let sends = 0;
  const preview = createFlowCreditServer({ env,
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) },
    finchModelTransport: async (url, init) => {
      sends++;
      assert.equal(url, "https://api.deepseek.com/chat/completions");
      const body = JSON.parse(init.body);
      assert.equal(body.model, "deepseek-flash");
      assert.deepEqual(body.thinking, { type: "disabled" });
      assert.equal(body.messages.at(-1).content, "请解释经营收入的含义。");
      assert.ok((await readdir(directory)).includes("reservation-0.json"));
      return Response.json({ choices: [{ message: { content: "经营收入是企业经营活动产生的收入。" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 500, completion_tokens: 20, total_tokens: 520 } });
    }
  });
  t.after(() => preview.drainLogs());
  const headers = { "content-type": "application/json", authorization: "Bearer " + apiKey };
  for (const url of ["/api/v1/finch/stream", "/api/finch/agent", "/api/v1/agent/ask", "/api/v1/agent/ask/stream",
    "/api/v1/gateway", "/api/v1/gateway/history", "/api/v1/research", "/api/v1/assess", "/api/v1/chat",
    "/api/web/finch", "/fc/ai/v0.3/assess", "/api/v1/workflows/company-quick-assessment"]) {
    assert.equal((await requestOn(preview, "synthetic", { url, wireHeaders: headers })).status, 404, url);
  }
  assert.equal((await requestOn(preview, "", { url: "/api/v1/research/00000000-0000-4000-a000-000000000000", method: "GET", wireHeaders: headers })).status, 404);
  assert.equal((await requestOn(preview, "", { url: "/health", method: "GET", wireHeaders: {} })).status, 200);
  assert.equal((await requestOn(preview, "", { url: "/api/v1/finch/schema", method: "GET", wireHeaders: {} })).status, 200);
  const question = "我同意将本次问题及必要研究上下文发送给 DeepSeek API。\n请解释经营收入的含义。";
  assert.equal((await requestOn(preview, question, { wireHeaders: {} })).status, 401);
  assert.equal((await requestOn(preview, "请解释经营收入的含义。", { wireHeaders: headers })).status, 400);
  assert.equal(sends, 0);
  const first = await requestOn(preview, question, { wireHeaders: headers });
  assert.equal(first.status, 200);
  assert.equal(first.envelope.data.modelUsed, true);
  assert.equal(first.envelope.data.model, "deepseek-flash");
  assert.equal(sends, 1);
  assert.equal((await requestOn(preview, question, { wireHeaders: headers })).status, 503);
  assert.equal(sends, 1);
});

test("operating Finch reports readiness and rejects a new invocation before dispatch when capacity is low or busy", async t => {
  const directory = await mkdtemp(join(runtime, "operating-budget-"));
  const env = { AUTH_ENABLED: "true", FLOWCREDIT_API_KEY: apiKey, FC_FINCH_TEXT_CONSENT_ENABLED: "true",
    FC_FINCH_RELEASE_ONLY: "true", FC_AGENT_MODEL: "deepseek-flash", DEEPSEEK_BASE_URL: "https://api.deepseek.com",
    DEEPSEEK_API_KEY: "synthetic-test-only", FC_FINCH_BUDGET_DIR: directory,
    FC_FINCH_BUDGET_MICROUSD: "1288512", FC_FINCH_OPERATING_BUDGET_MICROUSD: "1288512",
    FC_FINCH_INPUT_RATE_MICROUSD: "1", FC_FINCH_OUTPUT_RATE_MICROUSD: "4" };
  await writeFile(join(directory, "policy.json"), JSON.stringify(finchBudgetPolicy(env)));
  let sends = 0, release, entered;
  const hold = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  const preview = createFlowCreditServer({ env,
    secEdgarConnector: { lookupPublicCompany: async () => ({ ok: false }) },
    finchModelTransport: async () => {
      sends++;
      entered();
      await hold;
      return Response.json({ choices: [{ message: { content: "经营收入是企业经营活动产生的收入。" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 500, completion_tokens: 20, total_tokens: 520 } });
    }
  });
  t.after(() => preview.drainLogs());
  const headers = { "content-type": "application/json", authorization: "Bearer " + apiKey };
  const question = "我同意将本次问题及必要研究上下文发送给 DeepSeek API。\n请解释经营收入的含义。";
  const ready = () => requestOn(preview, "", { url: "/ready", method: "GET", wireHeaders: {} });
  const preflight = (prompt = question, wireHeaders = headers) => requestOn(preview, prompt,
    { url: "/api/v1/finch/preflight", wireHeaders });
  assert.equal((await ready()).status, 200);
  assert.equal((await preflight(question, {})).status, 401);
  const example = "请解释经营收入的含义。";
  const missing = await preflight(example);
  assert.equal(missing.status, 400);
  assert.equal(missing.envelope.error.code, "MODEL_CONSENT_REQUIRED");
  assert.ok(missing.envelope.error.message.includes(question));
  const rejected = await requestOn(preview, example, { wireHeaders: headers });
  assert.equal(rejected.status, 400);
  assert.deepEqual(rejected.envelope.error, missing.envelope.error);
  await preview.drainLogs();
  const logs = join(runtime, "logs");
  const events = (await readdir(logs)).filter(name => name.endsWith(".jsonl"))
    .flatMap(name => readFileSync(join(logs, name), "utf8").trim().split("\n").map(line => JSON.parse(line)));
  for (const { envelope } of [missing, rejected]) {
    const event = events.find(item => item.requestId === envelope.requestId);
    assert.equal(event.run.phase, "failed");
    assert.equal(event.errorClass, "MODEL_CONSENT_REQUIRED");
    assert.ok(!JSON.stringify(event).includes(example));
  }
  assert.equal((await preflight(question.split("\n")[0])).envelope.error.code, "FINCH_QUESTION_REQUIRED");
  const multipart = await requestOn(preview, "", { wireHeaders: headers, content: [
    { type: "text", text: question }, { type: "text", text: "second" }
  ] });
  assert.equal(multipart.envelope.error.code, "FINCH_SINGLE_TEXT_REQUIRED");
  assert.equal((await preflight("引用：" + question)).status, 400);
  assert.equal((await preflight("  \n" + question.replace("\n", "  \r\n"))).envelope.accepted, true);
  const english = await preflight("Explain revenue.");
  assert.match(english.envelope.error.message, /I consent to sending/);
  const admitted = await preflight();
  assert.equal(admitted.status, 200);
  assert.equal(admitted.envelope.accepted, true);
  assert.equal(sends, 0);
  assert.deepEqual(await readdir(directory), ["policy.json"]);
  const first = requestOn(preview, question, { wireHeaders: headers });
  await started;
  try {
    assert.equal((await ready()).status, 503);
    assert.ok([429, 503].includes((await preflight()).status));
    assert.equal((await requestOn(preview, question, { wireHeaders: headers })).status, 429);
    assert.equal(sends, 1);
  } finally { release(); }
  assert.equal((await first).status, 200);
  assert.equal((await ready()).status, 503);
  assert.equal((await preflight()).status, 503);
  assert.equal((await requestOn(preview, "", { url: "/health", method: "GET", wireHeaders: {} })).status, 200);
  assert.equal((await requestOn(preview, question, { wireHeaders: headers })).status, 503);
  assert.equal(sends, 1);
  assert.ok(!(await readdir(directory)).includes("invocation.lock"));
});
