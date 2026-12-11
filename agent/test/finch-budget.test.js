import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createFinchBudgetTransport, finchBudgetPolicy, FINCH_PROVIDER_URL } from "../src/llm/finch-budget.js";

async function fixture(t, slots = 2) {
  const directory = await mkdtemp(join(tmpdir(), "finch-budget-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const env = { FC_FINCH_BUDGET_DIR: directory, FC_FINCH_BUDGET_MICROUSD: String(143168 * slots),
    FC_FINCH_INPUT_RATE_MICROUSD: "1", FC_FINCH_OUTPUT_RATE_MICROUSD: "4" };
  const policy = finchBudgetPolicy(env);
  assert.equal(policy.slots, slots);
  await writeFile(join(directory, "policy.json"), JSON.stringify(policy));
  return { env, directory, policy };
}
const request = { method: "POST", body: JSON.stringify({ model: "deepseek-flash", messages: [{ role: "user", content: "synthetic" }], max_tokens: 2000 }) };
function response(prompt = 25, completion = 7) {
  return Response.json({ choices: [{ message: { content: "synthetic" } }], usage: { prompt_tokens: prompt, completion_tokens: completion } });
}

test("transport reserves every attempt before sending and persists exhaustion across instances", async t => {
  const { env, directory, policy } = await fixture(t);
  let sends = 0;
  const provider = async (_url, init) => {
    sends++;
    assert.equal(init.redirect, "error");
    assert.deepEqual(JSON.parse(init.body).thinking, { type: "disabled" });
    assert.ok((await readdir(directory)).some(name => name.startsWith("reservation-")));
    if (sends === 1) throw new Error("connection lost after dispatch");
    return response();
  };
  const a = createFinchBudgetTransport(env, provider);
  await assert.rejects(a.request(FINCH_PROVIDER_URL, request));
  const b = createFinchBudgetTransport(env, provider);
  assert.equal((await b.request(FINCH_PROVIDER_URL, request)).status, 200);
  assert.equal(a.available(), false);
  await assert.rejects(a.request(FINCH_PROVIDER_URL, request), { code: "FINCH_BUDGET_DENIED" });
  assert.equal(sends, 2);
  assert.equal(JSON.parse(await readFile(join(directory, "reservation-0.json"), "utf8")).reservedMicroUSD, policy.reserve);
  assert.equal(JSON.parse(await readFile(join(directory, "receipt-0.json"), "utf8")).state, "UNKNOWN");
  assert.equal(JSON.parse(await readFile(join(directory, "receipt-1.json"), "utf8")).completionTokens, 7);
});

test("parallel admission across instances does not exceed persistent slot count", async t => {
  const { env } = await fixture(t, 1);
  let sends = 0;
  const provider = async () => { sends++; return response(); };
  const a = createFinchBudgetTransport(env, provider);
  const b = createFinchBudgetTransport(env, provider);
  const results = await Promise.allSettled([a.request(FINCH_PROVIDER_URL, request), b.request(FINCH_PROVIDER_URL, request)]);
  assert.equal(results.filter(x => x.status === "fulfilled").length, 1);
  assert.equal(sends, 1);
});

test("invalid endpoint, oversized context, streaming and output cap never dispatch", async t => {
  const { env } = await fixture(t);
  let sends = 0;
  const gate = createFinchBudgetTransport(env, async () => { sends++; return response(); });
  for (const [url, req] of [
    ["https://example.invalid", request],
    [FINCH_PROVIDER_URL, { ...request, body: "a".repeat(131073) }],
    [FINCH_PROVIDER_URL, { ...request, body: JSON.stringify({ model: "other", max_tokens: 2000 }) }],
    [FINCH_PROVIDER_URL, { ...request, body: JSON.stringify({ model: "deepseek-flash", max_tokens: 2001 }) }],
    [FINCH_PROVIDER_URL, { ...request, body: JSON.stringify({ model: "deepseek-flash", max_tokens: 2000, stream: true }) }]
  ]) await assert.rejects(gate.request(url, req), { code: "FINCH_BUDGET_DENIED" });
  assert.equal(sends, 0);
  assert.equal(gate.available(), true);
});

test("provider usage violation halts future admission across restart", async t => {
  const { env } = await fixture(t);
  let sends = 0;
  const provider = async () => { sends++; return response(25, 2001); };
  await assert.rejects(createFinchBudgetTransport(env, provider).request(FINCH_PROVIDER_URL, request), { code: "FINCH_BUDGET_DENIED" });
  const after = createFinchBudgetTransport(env, provider);
  assert.equal(after.available(), false);
  await assert.rejects(after.request(FINCH_PROVIDER_URL, request), { code: "FINCH_BUDGET_DENIED" });
  assert.equal(sends, 1);
});

test("unprovisioned or changed budget policy fails closed", async t => {
  const { env, directory } = await fixture(t);
  const active = createFinchBudgetTransport(env, async () => { assert.fail("changed policy must not dispatch"); });
  assert.throws(() => createFinchBudgetTransport({ ...env, FC_FINCH_BUDGET_MICROUSD: "1000000" }), /policy.*mismatch/);
  await writeFile(join(directory, "policy.json"), "{}");
  assert.equal(active.available(), false);
  await assert.rejects(active.request(FINCH_PROVIDER_URL, request), { code: "FINCH_BUDGET_DENIED" });
  await rm(join(directory, "policy.json"));
  assert.throws(() => createFinchBudgetTransport(env));
});
