import assert from "node:assert/strict";
import test from "node:test";
import {
  createRiskModel, RETRYABLE_MODEL_CODES, parseToolArguments, addUsage, finalAnswer
} from "../src/llm/risk-model.js";
import { SYSTEM_PROMPT_RISK, buildSystemMessage } from "../src/llm/risk-prompt.js";
import { createRiskAssistant as harnessCreate, MAX_STEPS_RISK } from "../src/harness/risk-agent.js";
import { createRiskAssistant as facadeCreate, SYSTEM_PROMPT_RISK as facadePrompt, MAX_STEPS_RISK as facadeSteps } from "../src/risk-assistant.js";

test("facade preserves the public exports and points at the harness implementation", () => {
  assert.equal(facadeCreate, harnessCreate);
  assert.equal(facadePrompt, SYSTEM_PROMPT_RISK);
  assert.equal(facadeSteps, MAX_STEPS_RISK);
  assert.equal(MAX_STEPS_RISK, 4);
});

test("risk-model forwards chat, stream, thinking and abort signal without reshaping", async () => {
  const calls = [];
  const client = {
    model: "deepseek-chat",
    configured: () => true,
    chat: async args => { calls.push({ kind: "chat", args }); return { message: { content: "ok" } }; },
    chatStream: async args => { calls.push({ kind: "stream", args }); return { message: { content: "ok" } }; }
  };
  const model = createRiskModel(client);
  assert.equal(model.model, "deepseek-chat");
  assert.equal(model.configured(), true);
  assert.equal(model.supportsStreaming(), true);

  const signal = new AbortController().signal;
  const onDelta = () => {};
  const onThinking = () => {};
  await model.chat({ messages: [], tools: [], signal });
  await model.stream({ messages: [], tools: [], signal, onDelta, onThinking });
  assert.equal(calls[0].args.signal, signal);
  assert.equal(calls[1].args.signal, signal);
  assert.equal(calls[1].args.onDelta, onDelta);
  assert.equal(calls[1].args.onThinking, onThinking);
});

test("risk-model only retries the frozen transient error classes", () => {
  const model = createRiskModel({ model: "x", configured: () => true, chat: async () => ({}) });
  assert.equal(model.isRetryable({ code: undefined }), true);
  for (const code of RETRYABLE_MODEL_CODES) assert.equal(model.isRetryable({ code }), true, code);
  assert.equal(model.isRetryable({ code: "MODEL_ABORTED" }), false);
  assert.equal(model.isRetryable({ code: "HARNESS_UNCONFIGURED" }), false);
});

test("protocol helpers keep the existing parsing, usage and truncation semantics", () => {
  assert.deepEqual(parseToolArguments(""), {});
  assert.deepEqual(parseToolArguments('{"a":1}'), { a: 1 });
  assert.throws(() => parseToolArguments("{"));
  assert.deepEqual(addUsage({ prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 }, { prompt_tokens: 4, completion_tokens: 5, total_tokens: 9 }),
    { prompt_tokens: 5, completion_tokens: 7, total_tokens: 12 });
  assert.equal(finalAnswer({ content: "x" }, "length").truncated, true);
  assert.match(finalAnswer({ content: "x" }, "length").answer, /截断/);
  assert.equal(finalAnswer({ content: "x" }, "stop").answer, "x");
});

test("system message injects the deterministic intent only when known", () => {
  assert.equal(buildSystemMessage("unclear"), SYSTEM_PROMPT_RISK);
  assert.match(buildSystemMessage("facts"), /ROUTING HINT \(deterministic, not a capability limit\): facts/);
  assert.match(SYSTEM_PROMPT_RISK, /tool outputs are the only source of numbers/);
  assert.match(SYSTEM_PROMPT_RISK, /Never output PD/);
});