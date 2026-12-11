/* Finch-only transport admission. Persistent, non-refundable reservations,
 * not a provider billing guarantee. Never store request text or credentials.
 * The operator must provision a dedicated persistent ledger and policy file.
 */
import { openSync, closeSync, fsyncSync, writeFileSync, readFileSync, existsSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { ModelGatewayError } from "../../core/model-gateway.js";

export const FINCH_PROVIDER_URL = "https://api.deepseek.com/chat/completions";
export const FINCH_PROVIDER_MODEL = "deepseek-flash";
const MAX_BODY_BYTES = 128 * 1024;
const INPUT_ALLOWANCE = MAX_BODY_BYTES + 4096;
const MAX_OUTPUT = 2000;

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

export function createFinchBudgetTransport(env, transport = globalThis.fetch) {
  const directory = env.FC_FINCH_BUDGET_DIR;
  if (typeof directory !== "string" || !isAbsolute(directory) || !statSync(directory).isDirectory()) {
    throw new Error("Finch budget requires an existing absolute persistent ledger directory");
  }
  const policy = finchBudgetPolicy(env);
  // Deliberately never initialize or reset a ledger from the web process.
  function policyMatches() {
    try {
      const stored = JSON.parse(readFileSync(join(directory, "policy.json"), "utf8"));
      return !!stored && Object.keys(stored).length === Object.keys(policy).length &&
        Object.entries(policy).every(([key, value]) => stored[key] === value);
    } catch { return false; }
  }
  if (!policyMatches()) throw new Error("Finch budget policy missing or mismatch");
  const slotPath = i => join(directory, "reservation-" + i + ".json");
  const haltPath = join(directory, "HALTED");
  let localHalt = false;
  const available = () => !localHalt && policyMatches() &&
    !existsSync(haltPath) && Array.from({ length: policy.slots }, (_, i) => i).some(i => !existsSync(slotPath(i)));
  function reserve() {
    if (localHalt || !policyMatches() || existsSync(haltPath)) throw denied("Finch budget halted or ledger unavailable");
    for (let i = 0; i < policy.slots; i++) {
      try {
        durableCreate(slotPath(i), { reservedMicroUSD: policy.reserve, at: new Date().toISOString() }, directory);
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
  return Object.freeze({ request, available, policy: Object.freeze(policy) });
}
