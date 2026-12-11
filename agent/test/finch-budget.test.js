import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createFinchBudgetTransport, finchBudgetPolicy, FINCH_PROVIDER_URL, appendFinchBudgetGrant, FINCH_INVOCATION_SLOTS } from "../src/llm/finch-budget.js";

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

test("operating grants preserve all base records and require independently matching cumulative target", async t => {
  const { env, directory, policy } = await fixture(t, 6);
  const provider = async () => response();
  const original = createFinchBudgetTransport(env, provider);
  for (let i = 0; i < 5; i++) await original.request(FINCH_PROVIDER_URL, request);
  const names = await readdir(directory);
  const before = new Map(await Promise.all(names.map(async name => [name, await readFile(join(directory, name))])));
  const target = policy.reserve * 16;
  const operating = { ...env, FC_FINCH_OPERATING_BUDGET_MICROUSD: String(target) };
  assert.throws(() => createFinchBudgetTransport(operating, provider), /policy.*mismatch/);
  assert.deepEqual(appendFinchBudgetGrant(env, { expectedBudget: policy.budget, budget: target, approval: "offline-fixture" }),
    { budget: target, slots: 16, used: 5, sequence: 1 });
  assert.equal(original.available(), false);
  assert.throws(() => createFinchBudgetTransport(env, provider), /policy.*mismatch/);
  const gate = createFinchBudgetTransport(operating, provider);
  assert.deepEqual(gate.capacity(), { operating: true, ready: true, busy: false, remaining: 11, required: 9 });
  for (const [name, bytes] of before) assert.deepEqual(await readFile(join(directory, name)), bytes);
  assert.throws(() => appendFinchBudgetGrant(env, { expectedBudget: policy.budget, budget: target + policy.reserve, approval: "stale" }));
  assert.throws(() => appendFinchBudgetGrant(env, { expectedBudget: target, budget: target, approval: "replay" }));
  assert.throws(() => appendFinchBudgetGrant(env, { expectedBudget: target, budget: target + policy.reserve, approval: "offline-fixture" }));
  await assert.rejects(gate.request(FINCH_PROVIDER_URL, request), { code: "FINCH_BUDGET_DENIED" });
  await gate.runInvocation(async () => {
    for (let i = 0; i < 3; i++) await gate.request(FINCH_PROVIDER_URL, request);
  });
  assert.equal(gate.capacity().remaining, 8);
  assert.equal(gate.available(), false);
  await assert.rejects(gate.runInvocation(async () => assert.fail("must reject before invoking")), { code: "FINCH_CAPACITY_UNAVAILABLE" });
  const target2 = policy.reserve * 20;
  appendFinchBudgetGrant(env, { expectedBudget: target, budget: target2, approval: "offline-fixture-2" });
  assert.equal(gate.available(), false);
  const restarted = createFinchBudgetTransport({ ...operating, FC_FINCH_OPERATING_BUDGET_MICROUSD: String(target2) }, provider);
  assert.equal(restarted.capacity().remaining, 12);
  await rm(join(directory, "grant-1.json"));
  assert.equal(restarted.available(), false);
  await assert.rejects(restarted.runInvocation(async () => assert.fail("broken chain")), { code: "FINCH_CAPACITY_UNAVAILABLE" });
});

test("operating invocation is serialized and cannot exceed its transport attempt cap", async t => {
  const { env, policy } = await fixture(t, 12);
  let sends = 0;
  const gate = createFinchBudgetTransport({ ...env, FC_FINCH_OPERATING_BUDGET_MICROUSD: String(policy.budget) }, async () => {
    sends++; return response();
  });
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const running = gate.runInvocation(async () => {
    await hold;
    for (let i = 0; i < FINCH_INVOCATION_SLOTS; i++) await gate.request(FINCH_PROVIDER_URL, request);
    await assert.rejects(gate.request(FINCH_PROVIDER_URL, request), { code: "FINCH_BUDGET_DENIED" });
  });
  assert.equal(gate.capacity().busy, true);
  const peer = createFinchBudgetTransport({ ...env, FC_FINCH_OPERATING_BUDGET_MICROUSD: String(policy.budget) }, async () => { assert.fail("peer must not dispatch"); });
  assert.equal(peer.capacity().busy, true);
  await assert.rejects(peer.runInvocation(async () => assert.fail("peer must not run")), { code: "FINCH_BUSY" });
  assert.throws(() => appendFinchBudgetGrant(env, { expectedBudget: policy.budget, budget: policy.budget + policy.reserve, approval: "busy" }));
  await assert.rejects(gate.runInvocation(async () => assert.fail("must not run")), { code: "FINCH_BUSY" });
  await assert.rejects(gate.request(FINCH_PROVIDER_URL, request), { code: "FINCH_BUDGET_DENIED" });
  release();
  await running;
  assert.equal(sends, 9);
  assert.equal(gate.capacity().remaining, 3);
  assert.equal(gate.capacity().busy, false);
});

test("abandoned invocation lock is fail closed after process reconstruction", async t => {
  const { env, directory, policy } = await fixture(t, 12);
  await writeFile(join(directory, "invocation.lock"), "{}");
  const gate = createFinchBudgetTransport({ ...env, FC_FINCH_OPERATING_BUDGET_MICROUSD: String(policy.budget) });
  assert.equal(gate.capacity().busy, true);
  await assert.rejects(gate.runInvocation(async () => assert.fail("stale lock must block")), { code: "FINCH_BUSY" });
});

test("unfinished reservation remains consumed and blocks operating admission and grants", async t => {
  const { env, directory, policy } = await fixture(t, 12);
  await writeFile(join(directory, "reservation-0.json"), JSON.stringify({ reservedMicroUSD: policy.reserve, at: new Date().toISOString() }));
  const gate = createFinchBudgetTransport({ ...env, FC_FINCH_OPERATING_BUDGET_MICROUSD: String(policy.budget) });
  assert.equal(gate.capacity().remaining, 11);
  assert.equal(gate.capacity().ready, false);
  await assert.rejects(gate.runInvocation(async () => assert.fail("unreconciled reservation")), { code: "FINCH_CAPACITY_UNAVAILABLE" });
  assert.throws(() => appendFinchBudgetGrant(env, { expectedBudget: policy.budget, budget: policy.budget + policy.reserve, approval: "unsettled" }));
});

test("halt and orphan receipt deny grants; grant tamper and policy rollback fail closed", async t => {
  const { env, directory, policy } = await fixture(t, 6);
  const target = policy.reserve * 16;
  const grant = { expectedBudget: policy.budget, budget: target, approval: "fixture" };
  await writeFile(join(directory, "HALTED"), "{}");
  assert.throws(() => appendFinchBudgetGrant(env, grant));
  await rm(join(directory, "HALTED"));
  await writeFile(join(directory, "receipt-0.json"), "{}");
  assert.throws(() => appendFinchBudgetGrant(env, grant), /orphan/);
  await rm(join(directory, "receipt-0.json"));
  appendFinchBudgetGrant(env, grant);
  const op = { ...env, FC_FINCH_OPERATING_BUDGET_MICROUSD: String(target) };
  const gate = createFinchBudgetTransport(op);
  await writeFile(join(directory, "grant-1.json"), "{}");
  assert.equal(gate.available(), false);
  assert.throws(() => createFinchBudgetTransport(op), /policy.*mismatch/);
});
