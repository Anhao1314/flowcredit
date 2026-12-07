import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createResearchHistory } from "../src/research-history.js";

test("history snapshots are immutable and stale revisions cannot overwrite them", () => {
  const history = createResearchHistory();
  const snapshot = { hypotheses: [{ id: "cash", status: "unknown" }] };
  history.append("case", 0, snapshot);
  snapshot.hypotheses[0].status = "supported";
  const next = history.append("case", 1, snapshot);
  assert.deepEqual(next.comparison, [{ id: "cash", previousStatus: "unknown", currentStatus: "supported" }]);
  next.history[0].hypotheses[0].status = "changed";
  assert.equal(history.get("case").history[0].hypotheses[0].status, "unknown");
  assert.throws(() => history.append("case", 1, snapshot), { code: "RESEARCH_REVISION_CONFLICT" });
});

test("disk-backed history recovers after restart and refuses corruption", t => {
  const directory = mkdtempSync(join(tmpdir(), "research-history-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const id = "chat-" + randomUUID();
  const initial = createResearchHistory({ directory });
  initial.append(id, 0, { hypotheses: [{ id: "cash", status: "unknown" }] });
  const reopened = createResearchHistory({ directory });
  assert.equal(reopened.get(id).revision, 1);
  assert.throws(() => reopened.get("../bad"), /UUID/);
  writeFileSync(join(directory, readdirSync(directory)[0]), "{}");
  assert.throws(() => reopened.get(id), { code: "CHECKPOINT_VERSION_MISMATCH" });
});

test("reason-only changes appear and history limits preserve previous revisions", () => {
  const history = createResearchHistory();
  const make = reason => ({ hypotheses: [{ id: "cash", status: "supported", reason }] });
  history.append("case", 0, make("100"));
  assert.deepEqual(history.append("case", 1, make("200")).comparison, [
    { id: "cash", previousStatus: "supported", currentStatus: "supported", previousReason: "100", currentReason: "200" }
  ]);
  assert.throws(() => history.append("case", 2, { answer: "a".repeat(900_000) }), { code: "RESEARCH_HISTORY_FULL" });
  for (let revision = 2; revision < 20; revision += 1) history.append("case", revision, make("200"));
  assert.throws(() => history.append("case", 20, make("300")), { code: "RESEARCH_HISTORY_FULL" });
  assert.equal(history.get("case").revision, 20);
});

test("preview performs the same validation without persisting", () => {
  const history = createResearchHistory();
  const snapshot = { company: "Example", question: "Cash?", period: "2026-02" };
  const candidate = history.preview("case", 0, snapshot);
  assert.equal(history.get("case"), null);
  assert.deepEqual(history.append("case", 0, snapshot), candidate);
  assert.throws(() => history.preview("case", 1, { ...snapshot, period: "2026-01" }), { code: "RESEARCH_SCOPE_CONFLICT" });
});
