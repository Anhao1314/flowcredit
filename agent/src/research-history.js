import { createHash } from "node:crypto";
import { isAbsolute, join } from "node:path";
import { JsonCheckpointFile } from "../core/checkpoint-file.js";

const MAX_REVISIONS = 20;
const MAX_BYTES = 900_000;
const VERSION = "flowcredit.research-history/v1";
const RANDOM_ID = /^(?:chat-)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isRecord = value => value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;

function assertJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))) return;
  if (Array.isArray(value)) {
    for (const item of value) assertJson(item);
  } else if (isRecord(value)) {
    for (const item of Object.values(value)) assertJson(item);
  } else {
    throw new TypeError("Research snapshots must be JSON values");
  }
}

function statuses(snapshot) {
  if (!isRecord(snapshot)) throw new TypeError("Research snapshot must be an object");
  const hypotheses = snapshot.hypotheses ?? [];
  if (!Array.isArray(hypotheses)) throw new TypeError("Research hypotheses must be an array");
  const byId = new Map();
  for (const item of hypotheses) {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id.trim() ||
      typeof item.status !== "string" || !item.status.trim() || byId.has(item.id)) {
      throw new TypeError("Research hypotheses must have unique IDs and valid statuses");
    }
    if (item.reason != null && typeof item.reason !== "string") throw new TypeError("Invalid hypothesis reason");
    byId.set(item.id, { status: item.status, reason: item.reason ?? null });
  }
  return byId;
}

function comparisonFor(history) {
  const previous = history.length < 2 ? new Map() : statuses(history.at(-2));
  const current = statuses(history.at(-1));
  return [...new Set([...previous.keys(), ...current.keys()])].flatMap(id => {
    const before = previous.get(id);
    const after = current.get(id);
    const previousStatus = before?.status ?? null;
    const currentStatus = after?.status ?? null;
    const previousReason = before?.reason ?? null;
    const currentReason = after?.reason ?? null;
    if (previousStatus === currentStatus && previousReason === currentReason) return [];
    return [{ id, previousStatus, currentStatus,
      ...(previousReason !== null || currentReason !== null ? { previousReason, currentReason } : {}) }];
  });
}

/** Synchronous compare-and-swap for a single server process. */
export function createResearchHistory({ directory = null } = {}) {
  if (directory !== null && (typeof directory !== "string" || !isAbsolute(directory))) {
    throw new TypeError("Research history directory must be an absolute path");
  }
  const memory = new Map();

  function checkpointFor(id) {
    if (typeof id !== "string" || !id.trim() || id.length > 80) throw new TypeError("Invalid research ID");
    if (!directory) return null;
    if (!RANDOM_ID.test(id)) throw new TypeError("Persistent research requires a random UUID");
    const filename = createHash("sha256").update(id).digest("hex") + ".json";
    return new JsonCheckpointFile(join(directory, filename), { version: VERSION });
  }

  function load(id, checkpoint) {
    const record = checkpoint ? checkpoint.load() : memory.get(id);
    if (!record) return null;
    const { revision, history } = record;
    if (!Number.isSafeInteger(revision) || revision < 1 || revision > MAX_REVISIONS || !Array.isArray(history) || revision !== history.length) {
      throw new TypeError("Invalid research history checkpoint");
    }
    for (const snapshot of history) {
      assertJson(snapshot);
      statuses(snapshot);
    }
    return { revision, history, comparison: comparisonFor(history) };
  }

  function get(id) {
    return structuredClone(load(id, checkpointFor(id)));
  }

  function prepare(id, expectedRevision, snapshot) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      throw new TypeError("Expected research revision must be a nonnegative integer");
    }
    const checkpoint = checkpointFor(id);
    const existing = load(id, checkpoint);
    if ((existing?.revision ?? 0) !== expectedRevision) {
      const error = new Error("Research revision does not match the current revision");
      error.code = "RESEARCH_REVISION_CONFLICT";
      throw error;
    }
    assertJson(snapshot);
    statuses(snapshot);
    const last = existing?.history.at(-1);
    if (last && (last.company !== snapshot.company || last.question !== snapshot.question || snapshot.period < last.period)) {
      const error = new Error("Research scope changed or reporting period went backwards");
      error.code = "RESEARCH_SCOPE_CONFLICT";
      throw error;
    }
    const history = [...(existing?.history ?? []), structuredClone(snapshot)];
    const record = { revision: expectedRevision + 1, history };
    const response = { ...record, comparison: comparisonFor(history) };
    if (record.revision > MAX_REVISIONS || Buffer.byteLength(JSON.stringify(response)) > MAX_BYTES) {
      const error = new Error("Research history exceeds its revision or size limit");
      error.code = "RESEARCH_HISTORY_FULL";
      throw error;
    }
    return { checkpoint, record, response };
  }

  function preview(id, expectedRevision, snapshot) {
    return structuredClone(prepare(id, expectedRevision, snapshot).response);
  }

  function append(id, expectedRevision, snapshot) {
    const { checkpoint, record, response } = prepare(id, expectedRevision, snapshot);
    if (checkpoint) checkpoint.save(record);
    else memory.set(id, record);
    return structuredClone(response);
  }

  return { get, preview, append };
}
