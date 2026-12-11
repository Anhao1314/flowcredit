/* Finch-only transport admission. Persistent, non-refundable reservations,
 * not a provider billing guarantee. Never store request text or credentials.
 * The operator must provision a dedicated persistent ledger and policy file.
 */
import { openSync, closeSync, fsyncSync, writeFileSync, readFileSync, existsSync, statSync, readdirSync, unlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { isAbsolute, join } from "node:path";
import { ModelGatewayError } from "../../core/model-gateway.js";

export const FINCH_PROVIDER_URL = "https://api.deepseek.com/chat/completions";
export const FINCH_PROVIDER_MODEL = "deepseek-flash";
const MAX_BODY_BYTES = 128 * 1024;
const INPUT_ALLOWANCE = MAX_BODY_BYTES + 4096;
const MAX_OUTPUT = 2000;
// 4 model rounds * (1 initial + 1 retry) + 1 repair. The transport enforces
// this independently of harness changes; not a promise of a complete answer.
export const FINCH_INVOCATION_SLOTS = 9;
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

function integer(value, name) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0 || !/^[1-9]\d*$/.test(String(value))) throw new Error("Invalid " + name);
  return n;
}

export function finchBudgetPolicy(env) {
  const budget = integer(env.FC_FINCH_BUDGET_MICROUSD, "FC_FINCH_BUDGET_MICROUSD");
  const inputRate = integer(env.FC_FINCH_INPUT_RATE_MICROUSD, "FC_FINCH_INPUT_RATE_MICROUSD");
  const outputRate = integer(env.FC_FINCH_OUTPUT_RATE_MICROUSD, "FC_FINCH_OUTPUT_RATE_MICROUSD");
  const reserve = INPUT_ALLOWANCE * inputRate + MAX_OUTPUT * outputRate;
  const slots = Math.floor(budget / reserve);
  if (!Number.isSafeInteger(reserve) || slots < 1 || slots > 1000) throw new Error("Invalid Finch reservation capacity (1..1000 slots)");
  return { version: 1, model: FINCH_PROVIDER_MODEL, budget, inputRate, outputRate,
    bodyBytes: MAX_BODY_BYTES, inputAllowance: INPUT_ALLOWANCE, maxOutput: MAX_OUTPUT, reserve, slots };
}

function denied(message) { return new ModelGatewayError("FINCH_BUDGET_DENIED", message); }

function durableCreate(path, payload, directory) {
  const fd = openSync(path, "wx", 0o600);
  try { writeFileSync(fd, JSON.stringify(payload) + "\n"); fsyncSync(fd); }
  finally { closeSync(fd); }
  const dir = openSync(directory, "r");
  try { fsyncSync(dir); } finally { closeSync(dir); }
}

// The original policy is immutable. Grants form a cumulative, append-only
// chain, anchored to the exact policy bytes. Operator trust and protected
// storage are required; this is not a signature or an external audit log.
function readBudgetChain(directory, base) {
  const raw = readFileSync(join(directory, "policy.json"));
  const stored = JSON.parse(raw.toString("utf8"));
  if (!stored || Object.keys(stored).length !== Object.keys(base).length ||
      Object.entries(base).some(([key, value]) => stored[key] !== value)) throw new Error("Finch budget policy missing or mismatch");
  const names = readdirSync(directory);
  const grants = names.filter(n => n.startsWith("grant-"));
  if (grants.length > 1000) throw new Error("Finch grant chain too long");
  let budget = base.budget, previousHash = sha256(raw);
  const approvals = new Set();
  for (let i = 1; i <= grants.length; i++) {
    const bytes = readFileSync(join(directory, "grant-" + i + ".json"));
    const grant = JSON.parse(bytes.toString("utf8"));
    if (grant.version !== 1 || grant.sequence !== i || grant.previousHash !== previousHash ||
        grant.previousBudget !== budget || !Number.isSafeInteger(grant.budget) || grant.budget <= budget ||
        Math.floor(grant.budget / base.reserve) > 1000 ||
        typeof grant.approval !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(grant.approval) ||
        typeof grant.at !== "string" || !Number.isFinite(Date.parse(grant.at)) ||
        Object.keys(grant).length !== 7 || approvals.has(grant.approval)) throw new Error("Invalid Finch budget grant");
    approvals.add(grant.approval);
    budget = grant.budget;
    previousHash = sha256(bytes);
  }
  const slots = Math.floor(budget / base.reserve);
  const reservations = names.filter(n => n.startsWith("reservation-"));
  const receipts = names.filter(n => n.startsWith("receipt-"));
  if (reservations.length > slots) throw new Error("Finch reservations outside authorized capacity");
  const used = reservations.length;
  const expected = new Set(Array.from({ length: used }, (_, i) => "reservation-" + i + ".json"));
  if (reservations.some(n => !expected.has(n)) ||
      receipts.some(n => !expected.has(n.replace(/^receipt-/, "reservation-")))) throw new Error("Finch ledger gap or orphan receipt");
  return { budget, slots, used, previousHash, sequence: grants.length, approvals,
    unsettled: reservations.length - receipts.length, halted: names.includes("HALTED") };
}

function releaseLock(path, directory) {
  unlinkSync(path);
  const dir = openSync(directory, "r");
  try { fsyncSync(dir); } finally { closeSync(dir); }
}

// Explicit operator action ONLY, while serving is stopped. The independently
// authorized target is supplied via the new deployment's env after the grant.
// No automatic renewal, no HTTP/tool entry point, no deletion of old records.
export function appendFinchBudgetGrant(env, { budget, approval, expectedBudget }) {
  const directory = env.FC_FINCH_BUDGET_DIR;
  if (typeof directory !== "string" || !isAbsolute(directory)) throw new Error("Absolute Finch ledger directory required");
  const base = finchBudgetPolicy(env);
  const target = integer(budget, "cumulative grant budget");
  const lock = join(directory, "invocation.lock");
  durableCreate(lock, { at: new Date().toISOString(), pid: process.pid, kind: "grant" }, directory);
  try {
    const current = readBudgetChain(directory, base);
    if (current.halted || current.unsettled !== 0 ||
        current.budget !== integer(expectedBudget, "expected current budget") ||
        target <= current.budget || Math.floor(target / base.reserve) <= current.slots ||
        Math.floor(target / base.reserve) > 1000 ||
        typeof approval !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(approval) ||
        current.approvals.has(approval)) throw new Error("Finch budget grant rejected");
    const grant = { version: 1, sequence: current.sequence + 1, previousHash: current.previousHash,
      previousBudget: current.budget, budget: target, approval, at: new Date().toISOString() };
    durableCreate(join(directory, "grant-" + grant.sequence + ".json"), grant, directory);
    return { budget: target, slots: Math.floor(target / base.reserve), used: current.used, sequence: grant.sequence };
  } finally { releaseLock(lock, directory); }
}

export function createFinchBudgetTransport(env, transport = globalThis.fetch) {
  const directory = env.FC_FINCH_BUDGET_DIR;
  if (typeof directory !== "string" || !isAbsolute(directory) || !statSync(directory).isDirectory()) {
    throw new Error("Finch budget requires an existing absolute persistent ledger directory");
  }
  const base = finchBudgetPolicy(env);
  const operating = env.FC_FINCH_OPERATING_BUDGET_MICROUSD != null;
  const target = operating ? integer(env.FC_FINCH_OPERATING_BUDGET_MICROUSD, "FC_FINCH_OPERATING_BUDGET_MICROUSD") : base.budget;
  const policy = { ...base, budget: target, slots: Math.floor(target / base.reserve) };
  const invocationContext = new AsyncLocalStorage();
  let active = null;
  // Deliberately never initialize or reset a ledger from the web process.
  function ledger() {
    try {
      const state = readBudgetChain(directory, base);
      return state.budget === target ? state : null;
    } catch { return null; }
  }
  if (!ledger()) throw new Error("Finch budget policy missing or mismatch");
  const slotPath = i => join(directory, "reservation-" + i + ".json");
  const haltPath = join(directory, "HALTED");
  const lockPath = join(directory, "invocation.lock");
  let localHalt = false;
  function capacity() {
    const state = ledger();
    const remaining = state ? state.slots - state.used : 0;
    const ready = !!state && !state.halted && !localHalt &&
      (!operating || state.unsettled === 0) && remaining >= (operating ? FINCH_INVOCATION_SLOTS : 1);
    return { operating, ready, busy: active !== null || (operating && existsSync(lockPath)), remaining, required: operating ? FINCH_INVOCATION_SLOTS : 1 };
  }
  const available = () => capacity().ready;
  async function runInvocation(fn) {
    if (!operating) return await fn();
    if (active || existsSync(lockPath)) throw new ModelGatewayError("FINCH_BUSY", "Another research request is in progress or requires operator reconciliation");
    if (!available()) throw new ModelGatewayError("FINCH_CAPACITY_UNAVAILABLE", "Research capacity unavailable");
    try { durableCreate(lockPath, { at: new Date().toISOString(), pid: process.pid }, directory); }
    catch (error) {
      if (error?.code === "EEXIST") throw new ModelGatewayError("FINCH_BUSY", "Another research request is in progress");
      throw new ModelGatewayError("FINCH_CAPACITY_UNAVAILABLE", "Research admission lock unavailable");
    }
    const ticket = { attempts: 0 };
    active = ticket;
    try {
      if (!available()) throw new ModelGatewayError("FINCH_CAPACITY_UNAVAILABLE", "Research capacity unavailable");
      return await invocationContext.run(ticket, fn);
    } finally {
      active = null;
      try { releaseLock(lockPath, directory); } catch { localHalt = true; }
    }
  }
  function reserve() {
    const state = ledger();
    if (localHalt || !state || state.halted) throw denied("Finch budget halted or ledger unavailable");
    const ticket = invocationContext.getStore();
    if (operating && (!active || ticket !== active || ticket.attempts >= FINCH_INVOCATION_SLOTS ||
        state.unsettled !== 0)) throw denied("Finch invocation budget unavailable");
    for (let i = 0; i < policy.slots; i++) {
      try {
        durableCreate(slotPath(i), { reservedMicroUSD: policy.reserve, at: new Date().toISOString() }, directory);
        if (operating) ticket.attempts++;
        return i;
      } catch (error) {
        if (error?.code === "EEXIST") continue;
        throw denied("Finch budget reservation could not be persisted");
      }
    }
    throw denied("Finch model reservation budget exhausted");
  }
  const request = async (url, init) => {
    if (url !== FINCH_PROVIDER_URL || init?.method !== "POST" || typeof init.body !== "string" ||
        Buffer.byteLength(init.body, "utf8") > policy.bodyBytes) throw denied("Finch provider request outside configured bounds");
    const body = JSON.parse(init.body);
    if (body.model !== policy.model || body.stream === true || !Number.isInteger(body.max_tokens) ||
        body.max_tokens < 1 || body.max_tokens > policy.maxOutput) throw denied("Finch provider model or output bound invalid");
    // Current harness replays tool calls without a reasoning_content field.
    // Pin non-thinking mode for the preview rather than silently depending on
    // the provider's default thinking protocol or risking truncated reasoning.
    body.thinking = { type: "disabled" };
    const wireBody = JSON.stringify(body);
    if (Buffer.byteLength(wireBody, "utf8") > policy.bodyBytes) throw denied("Finch wire request exceeds context bound");
    if (init.signal?.aborted) throw denied("Finch request cancelled before reservation");
    const slot = reserve();
    let receipt = { state: "UNKNOWN" };
    try {
      const response = await transport(url, { ...init, body: wireBody, redirect: "error" });
      if (!response.ok) { receipt = { state: "HTTP_ERROR", status: response.status }; return response; }
      const data = await response.clone().json().catch(() => null);
      const usage = data?.usage;
      if (Number.isSafeInteger(usage?.prompt_tokens) && usage.prompt_tokens >= 0 &&
          Number.isSafeInteger(usage?.completion_tokens) && usage.completion_tokens >= 0) {
        receipt = { state: "REPORTED_USAGE", promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens };
        if (usage.prompt_tokens > policy.inputAllowance || usage.completion_tokens > body.max_tokens) {
          localHalt = true;
          durableCreate(haltPath, { reason: "PROVIDER_USAGE_OUTSIDE_BOUND", slot }, directory);
          throw denied("Provider usage exceeded admission bounds; budget halted");
        }
      }
      return response;
    } finally {
      try { durableCreate(join(directory, "receipt-" + slot + ".json"), receipt, directory); }
      catch { localHalt = true; throw denied("Finch budget receipt could not be persisted"); }
    }
  };
  return Object.freeze({ request, available, capacity, runInvocation, policy: Object.freeze(policy) });
}
