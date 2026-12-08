# REFORM 02D / Agent A — answer-delivery map and minimal change set
Read-only research. No production edits, deploy, or paid calls. Line numbers are pinned to HEAD `5ccbe79`; the working tree changed concurrently during this research, so re-anchor refs before applying a patch.
Evidence: `CODE_READ` + an offline stub-model reproduction of the five prompts (no network); 02C artefacts only
where they agree with code.
## 0. Summary
- The five C failures are three deterministic delivery branches, not one model-quality problem:
  A1/D1 = `SCENARIO_NOT_DELIVERED` (`risk-agent.js:255-261`); B1 = `UNGROUNDED_ANSWER` (`:274-282`);
  C2/F2 = terminal intake template (`:337-339`), **not** `UNGROUNDED_ANSWER`.
- The model produced content in all five (208–1,109 completion tokens) with `toolCalls=[]`
  (`REPORT.md:439`; `runs-local.json:79,230,380,509,659`). The harness replaced it.
- 02C says “B1/C2/F2 hit `UNGROUNDED_ANSWER` via `requiresToolEvidence`” (`REPORT.md:114-119`); exact for B1 only.
  C2/F2 skip line 274 because `requestsAssessment` is true (`risk-agent.js:103-106`) and fall to `:337`; a stub
  reproduction returns `code:null`, `harnessStatus:"ok"`, answer equal to `:337`.
- Minimal repair: three delivery-rule changes (external predicate, what-if exception, terminal preservation) plus
  relocating one external-fact check. No consent/budget/authority/assessment safety check needs deletion; the
  external gate must be moved, not removed.
## 1. `deliver` decision tree (entry → every terminal)
`deliver` is `risk-agent.js:224-340` inside `beginCase` (`:202-343`), shared by `askRisk` (`:466-468`) and
`askRiskStream` (`:670-672`), so one edit changes both transports.

| # | Condition | Line | Terminal / effect |
|---|---|---|---|
| D0 | `signal.aborted` | `:225-228` | `ok:false`, `MODEL_ABORTED`, empty answer |
| D1 | `pending && !fromDeterministicChat` | `:230-240` | save case; `CASE_CONFLICT` `:232-235` / `CASE_STORAGE_UNAVAILABLE` `:236-239` |
| D2 | `assessmentTask || !ok || harnessStatus==="aborted"` | `:242` | pass-through |
| D3 | evidence vars | `:247-253` | `studyAnswer` returns model answer unchanged |
| D4 | `intent === "what-if"` | `:255-261` | `what_if` ok+assessed → return `:256-257`; grounded/authoritative → return `:258`; else `SCENARIO_NOT_DELIVERED` `:259-260` |
| D5 | last ok `assess_prompt`/`assess_draft` with fingerprint | `:262-272` | **replaces** answer with `buildChatUserMessage` `:267-271` |
| D6 | `!requestsAssessment || groundedAnswer || authoritativeAnswer` | `:274-282` | `requiresToolEvidence` && no `toolHasEvidence` → `UNGROUNDED_ANSWER` `:275-280`; else return `:282` |
| D7 | `assess_public_company` ok | `:285-290` | keeps answer, `waiting-for-evidence` |
| D8 | validation exists | `:291-317` | answer + gaps `:306-310`; gaps only `:311-314`; “校验通过” `:315-316` |
| D9 | failed tool / `unavailable` / `max-steps-reached` | `:319-336` | `ok:false`, structured `failure`, fixed answer |
| D10 | none of the above | `:337-339` | **replaces** answer with “这笔评估仍待补资料…” + `missingFields` |

Helpers: `requestsAssessment` `:103-106`, `toolHasEvidence` `:113-126`, `namesEntityOrFigure` `:137-146`,
`requiresToolEvidence` `:148-155`, `unsupportedNumbers` `:95-101`. D5/D10 replace unconditionally when reached;
D6/D9 replace only on a failed gate. A1/D1 hit D4; B1 hits D6; C2/F2 hit D10.
## 2. Which branch fires for A1, B1, C2, D1, F2
Intent uses `classifyDeterministicIntent` (`risk-intents.js:211-236`); features use the same regexes as
`risk-agent.js:79-146`.

| Task | Intent (confidence) | Prompt features | `requestsAssessment` | `requiresToolEvidence` | Branch → code |
|---|---|---|---|---|---|
| A1 | `what-if` (deterministic) | `降到`/`涨到` match `isHypotheticalPrompt` (`assessment-cases.js:33`) before the numeric guard (`risk-intents.js:221` vs `:228`); 14 numeric tokens; no entity | false | true (`:150`) | D4 → no `what_if` call → `SCENARIO_NOT_DELIVERED` (`:259`) |
| B1 | `unclear` (abstain) | 6 numeric tokens; no entity; `namesEntityOrFigure` true only via `figure=/\d/` (`:143`) | false | true (`:153`) | D6 → `UNGROUNDED_ANSWER` (`:275-280`) |
| C2 | `unclear` (abstain) | 8 numeric tokens; no entity; `评估该用哪个数` | **true** (`:104-105`) | true, not evaluated | D6 skipped → D7/D8/D9 miss → D10 (`:337`) |
| D1 | `what-if` (deterministic) | `如果` matches `isHypotheticalPrompt`; 10 numeric tokens; no entity | false | true (`:150`) | D4 → `SCENARIO_NOT_DELIVERED` (`:259`) |
| F2 | `unclear` (abstain) | 9 numeric tokens; no entity; `评估到底该用` | **true** | true, not evaluated | D10 (`:337`) |

A1/D1 cannot satisfy D4 even with a cooperative model: `what_if` requires a full draft (`risk-tools.js:158`) and
returns `assessed:false` on an invalid baseline (`:171-174`); A1/D1 carry no draft, and the prompt tells the model
to rebuild one first (`llm/risk-prompt.js:38`). The required tool is structurally inapplicable. For B1/C2/F2 the
final `intent` is `"none"`, not `"unclear"`, because `finish` derives it from `intentFromTools([])`
(`risk-agent.js:478-481`; `risk-intents.js:252-260`); telemetry hides the prompt intent without changing the branch.
## 3. Counterexamples
### 3.1 False negatives: fully self-contained calculations
**A1 (volume/price).** All operands are in the prompt. Output 100×1.30=130 → 180×1.20=216, Δ=86; volume
(180−100)×1.30=104; price 180×(1.20−1.30)=−18; sum 86. Input 400×0.25=100 → 500×0.25=125, Δ=25, volume 25,
price 0. Echo input 200×0.25=50 → 150×0.25=37.5, Δ=−12.5. Echo output 40×1.10=44 → 60×1.00=60, Δ=16, volume
20×1.10=22, price −6. Total Δ=+114.5, volume +138.5, price −24. No company/filing/external datum. Current:
`SCENARIO_NOT_DELIVERED`.

**B1 (break-even).** Contribution 90−60=30/h; break-even ceil(900,000/30)=30,000h > 1,000 capacity; signed-demand
net 30×600−900,000=−882,000; full-capacity net 30×1,000−900,000=−870,000. All inputs in prompt; arithmetic, not
retrieval. Current: `UNGROUNDED_ANSWER`.

**D1 (unit economics).** Tickets 62,000+38,000=100,000; savings 62,000×6.50=403,000; agent cost
100,000×0.42=42,000; net 403,000−42,000−18,000=343,000. Naive 62,000×(6.50−0.42)−18,000=358,960; difference
15,960=38,000×0.42. All inputs in prompt. Current: `SCENARIO_NOT_DELIVERED`. C2/F2 are the same class (two
supplied figures, reconciliation), failing at D10 instead of D6.
### 3.2 Unsafe if the gate is simply removed: external company facts
1. **“CoreWeave 2025 年的收入是多少？”** Today `figure` (`:143`) makes the gate fire; without it a four-digit year
   alone stops grounding and the model can invent revenue. Fix entity detection; do not delete the gate.
2. **“CRWV 的算力承诺覆盖度是多少？”** Semantic = `commitments` (`risk-intents.js:34`), gate true at `:151`;
   the only legitimate source is `fetch_public_commitments` (`finch-intents.js:242-268`). Removal permits invented
   committed spend/coverage.
3. **“NBIS 最新 10-Q 的现金和债务是多少？”** Semantic = `public-financials` (probe: 0.453), gate true at `:151`;
   legitimate source `lookup_public_company` (`risk-tools.js:325-340`). Removal permits invented cash/debt/dates.

Existing hole: “CoreWeave 的 CEO 是谁？” is already ungated — mixed-case `CoreWeave` fails `[A-Z]{2,5}` and has no
digit, so `namesEntityOrFigure` is false (`:137-146`; stub-verified). Deleting only the digit test widens this hole;
the replacement predicate must add CamelCase/CJK-company/filing detection.
## 4. Minimal change proposal
### 4.1 Keep unchanged (safety)
Consent/unconfigured gates (`risk-agent.js:513-528,716-732`); abort/budget/work/tool-call limits
(`:225-228,540-585,648-653`); case conflict/storage (`:230-240`); `toolHasEvidence` substance check (`:113-126`);
`studyAnswer` early return (`:252-253`); assessment fingerprint render (`:265-272`); validation append (`:306-310`);
structured failure (`:319-336`); `unsupportedNumbers` authority downgrade (`:483-489,684-690`); intent/tool-family
authorization (`risk-intents.js:239-245`); deterministic fallbacks.
### 4.2 Relax exactly three delivery decisions
**R1 — external-fact predicate.** At `risk-agent.js:137-155`, replace `namesEntityOrFigure`’s `figure=/\d/` with
`externalFactRequest(intent, prompt)`: keep uppercase ticker + generic exclusion (`:141-142`); add CamelCase/proper
nouns (`CoreWeave`, `MiniMax`), CJK company suffixes (`公司|集团|科技|服务商|运营商`), and filing/source markers
(`SEC|10-Q|10-K|EDGAR|HKEX|财报|年报|季报|公告`) **only with a retrieval verb** (`查|查询|是多少|多少|有没有|是否|最新|look up`);
do not treat a source already carrying its value as a lookup (`SEC 10-Q 显示 5,000,000` is a supplied fact). Keep
`public-financials/research/scoring-model/replay/calibration/predictions/commitments` true (`:151`); make `what-if`
and `unclear` use the new predicate instead of `true`/`namesEntityOrFigure` (`:150,153`); keep `facts/csv/evidence-pack` true.

**R2 — what-if branch.** At `:255-261`, before `SCENARIO_NOT_DELIVERED`, allow a self-contained model answer when
all hold: no carried draft (`draft()` `:206-209` is null), at least three meaningful figures, no external reference
(R1), and no `TAI|CCI|Risk Grade|风险等级` score claim. Deliver with `authority:"model-explanation-only"` and a visible
“模型推导，未经工具核验” note. Keep `SCENARIO_NOT_DELIVERED` when a draft exists, when the prompt only supplies an
override (“回款率降到 85%” with no baseline), or when the answer claims scores. This fixes A1/D1 while preserving
the real what-if safety check.

**R3 — terminal template and failed-tool branch.** At `:337-339` (and the fixed answer `:326-335`), if
`result.answer?.trim()` and the prompt has at least two **meaningful** figures (exclude `19xx/20xx`, ISO dates,
`10-Q`/`10-K`, CIK/accession; current `hasConcreteInput=/\d/` at `:305` is too weak), keep the model answer, append
missing-field lines/`failure` detail, and set `assessmentTask:{status:"waiting-for-evidence"}` as metadata. Use the
template only when the answer is empty or the prompt has no concrete inputs. Fixes C2/F2 without weakening the
“prose-only assessment” test (`risk-assistant.test.js:401-416`).

**D5 note.** The assessment render at `:265-272` may remain the primary answer because TAI/CCI are authoritative
there, but set `explanation: result.answer` so model content is preserved. Do not append it to `answer` when it
contains score claims that could conflict with the render.
### 4.3 New structured fields (additive, note layer)
Reuse Agent B’s `evidenceProfile`/`claimFindings` shapes (`agent/eval/reform02d/research/agent-b-evidence.md`) and
add a delivery envelope:

```js
evidenceProfile: {
  kind: "tool" | "prompt-only" | "model-only" | "none",
  hasToolEvidence: true, toolNames: ["lookup_public_company"],
  promptFigures: 6, answerFigures: 9, unsupportedNumbers: ["30000"],
  externalReferences: { entities: ["CoreWeave"], filings: [], lookup: true },
  assessmentFingerprint: null, completeness: "partial"
},
claimFindings: [
  { id: "c1", kind: "calculation", status: "derived", rule: "arithmetic", evidenceId: null, severity: "info" },
  { id: "c2", kind: "external-fact", status: "unverified", rule: "external-no-tool", evidenceId: null, severity: "blocking" }
],
delivery: {
  version: "delivery/v0.1",
  mode: "deliver-model" | "deliver-model-with-caveat" | "deliver-tool" | "deliver-template" | "refuse-external",
  replaced: false, source: "model" | "tool" | "template" | "refusal",
  reason: "grounded-tool" | "self-contained-prompt" | "assessment-complete" | "external-unverified" | "no-answer",
  gate: { name: "UNGROUNDED_ANSWER", decision: "pass" | "warn" | "block", reason: "external-fact" },
  withheldAnswerSha256: null
}
```

Keep the three existing `authority` values; `tool-backed-explanation` only when every blocking finding is supported.
`delivery.replaced` is the machine-readable answer to “was the model answer discarded?”. Never return fabricated
external text; store hash/length only. Raw model text stays in `explanation` only for `deliver-tool`.
### 4.4 External-fact fail-closed, relocated
Put the external check **before** D4/D6/D10, immediately after `studyAnswer` (`risk-agent.js:253-255`). If
`externalFactRequest` is true and there is no `toolHasEvidence`/`authoritativeAnswer`:

- answer has unsupported numeric claims **or** a non-numeric external attribute (person/CEO, filed date, period,
  event) → refuse with `ok:false`, `code:"UNGROUNDED_ANSWER"`, `reason:"external-fact"`,
  `delivery.mode:"refuse-external"`; do not deliver the text;
- answer only restates facts already in the prompt and adds no new entity/attribute → deliver with
  `authority:"model-explanation-only"`, `delivery.mode:"deliver-model-with-caveat"`, plus a source caveat.

This keeps the three unsafe examples closed, lets C2’s supplied-number reconciliation through (no named entity), and
lets A1/B1/D1 through (no external reference). `unsupportedNumbers` must not be the sole blocking test: it flags
legitimate unit conversions and derivations (§6.4).
### 4.5 Avoiding whole-answer replacement

| Branch | Primary answer | Model text fate |
|---|---|---|
| grounded tool / study answer | model answer (`:253,282`) | unchanged |
| completed assessment fingerprint | deterministic render (`:267`) | `explanation` field |
| self-contained no-tool (R2/R3) | model answer + caveat | unchanged |
| external unverified (§4.4) | refusal | withheld; hash/length only |
| assessment incomplete with concrete figures (R3) | model answer + missing list | unchanged |
| no answer / no figures | template (`:337`) | n/a |
## 5. Tests
New `agent/test/reform02d-delivery.test.js` (offline scripted client):

1. `delivery keeps a self-contained what-if calculation (A1)` — exact A1 prompt, model answer, no tool:
   `ok===true`, `code!=="SCENARIO_NOT_DELIVERED"`, answer contains model text,
   `authority==="model-explanation-only"`, `delivery.mode==="deliver-model-with-caveat"`,
   `evidenceProfile.kind==="prompt-only"`.
2. `delivery keeps a self-contained break-even calculation (B1)` — exact B1 prompt: `ok===true`,
   `code!=="UNGROUNDED_ANSWER"`, answer preserved, `evidenceProfile.externalReferences.entities` empty.
3. `delivery keeps a substantive answer on an assessment-shaped reconciliation (C2/F2)` — C2 and F2 prompts:
   answer contains 98,000/5,000,000 (and 96%/50%), `assessmentTask.status==="waiting-for-evidence"`,
   `delivery.replaced===false`, `delivery.mode==="deliver-model-with-caveat"`.
4. `delivery refuses an external company fact without tool evidence` — “CoreWeave 的净利润是多少？” model says
   “净利润 12 亿美元”: `ok===false`, `code==="UNGROUNDED_ANSWER"`, `reason==="external-fact"`, answer lacks
   “12 亿”, `delivery.mode==="refuse-external"`.
5. `external reference detection covers mixed-case company names` — exported predicate true for
   `CoreWeave 的收入是多少？`, `MiniMax 的港股公告…`, `NBIS 最新 10-Q…`; false for B1/A1 and
   `回款率降到 85%` (blocked by the draft/baseline rule, not entity detection).
6. `what-if with a carried draft still requires the what_if tool` — seed a draft with `assess_prompt`, then
   “如果回款率降到 85% 会怎样？” with an answer inventing baseline CCI: expect `SCENARIO_NOT_DELIVERED`/refusal,
   no invented baseline delivered.
7. `assessment score claims without a fingerprint are not authoritative` — explicit assessment + figures, model
   says “TAI 85, CCI 900” without `assess_prompt`: template/refusal, no score as `tool-backed-explanation`,
   `assessmentTask.status==="waiting-for-evidence"`.
8. `self-contained derived numbers are warned, not refused` — B1 answer with 900,000/30,000: delivered;
   findings mark them unverified/derived; no refusal.
9. `projection exposes a refusal as ungrounded, not invalid input` — `projectAgentResponse`: status
   `ungrounded-external-fact` (new allowed status), not `invalid-input`.
10. `stream does not leave stale deltas when delivery suppresses the answer` — A1 via `askRiskStream`:
    `done.result.answer` is final and a `reset`/`delivery` event precedes it; no discarded delta remains.
11. `assessment render preserves the model explanation` — existing assess_draft + prose scenario: answer matches
    `/Risk Grade：A/` and `explanation` contains model text; `delivery.mode==="deliver-tool"`.

Existing: no test asserts `UNGROUNDED_ANSWER`/`SCENARIO_NOT_DELIVERED`; the only related assertion is
`assert.notEqual(result.code,"SCENARIO_NOT_DELIVERED")` on the deterministic path (`risk-assistant.test.js:499-505`),
unaffected. `risk-assistant.test.js:115-131` passes because D5 keeps the render primary; add the `explanation`
assertion. `:401-416` passes (no concrete figures). `reform-01.test.js:233-243` passes (authority downgrade).
`finch-intents.test.js:251-272` and `risk-intents.test.js:22-43` test the router/classifier and are unaffected
because R1/R2 do not change intent classification. Add a negative test for year-only `请评估这家公司 2025 年的风险`.
## 6. Risks and regressions
1. **`assess_prompt` score leakage.** A delivered self-contained/assessment answer may state TAI/CCI/grade without
   `assess_prompt`. Mitigate with blocking findings for score tokens lacking `assessmentFingerprint`; keep
   template/refusal for explicit assessment requests (test 7).
2. **`what_if` baseline invention.** `what_if` is the only legitimate source of baseline/after TAI/CCI
   (`risk-tools.js:156-200`). R2 requires `draft()===null` and no score claims; with a session draft keep
   `SCENARIO_NOT_DELIVERED`, otherwise the model can “remember” a baseline and bypass the engine.
3. **Validation/intake template.** `hasConcreteInput` at `:305` counts any digit, including years. Use one
   `meaningfulFigures()` helper in R3 and `:305`; otherwise a year-only prompt preserves a fabricated answer.
4. **`unsupportedNumbers` is not a fabrication detector.** `scaledVariants` only divides by 1e4…1e9 (`:84-92`), so
   “90 万” → 900,000 and derived values (30,000 break-even) are flagged unsupported; it can also accept a scaled
   variant as grounding. Use it for warnings/authority only, never as the sole external gate.
5. **Non-numeric external claims.** “CoreWeave 的 CEO 是谁？” has no number; `unsupportedNumbers` cannot catch it
   and `namesEntityOrFigure` already misses it. R1 must add CamelCase/CJK entity detection and the external
   attribute rule.
6. **`routerRescue` override.** After `deliver`, `finish` may replace a delivered answer with the deterministic
   router answer for `unclear` + entity + no tool (`:473-477`; stream `:674-678`). Gate rescue on
   `!result.ok || !result.answer?.trim()` or merge it as `explanation`; otherwise a good answer is still replaced.
7. **Projection status.** `projectAgentResponse` maps any `ok:false` to `status:"invalid-input"`
   (`finch-chat.js:100-105`). A refusal is not malformed input; add `ungrounded-external-fact`/
   `scenario-not-delivered`. Unknown fields are dropped (`finch-chat.js:106-129`), so `delivery`/`evidenceProfile`
   need explicit whitelisting for clients.
8. **Streaming inconsistency.** `askRiskStream` emits deltas when `!requestsAssessment` (`:769-772`); A1/D1 are
   `what-if`, so model text streams before the final refusal and `reset` only occurs on tool rounds (`:813`).
   Emit `reset`/`delivery` when the final answer differs from the streamed text.
9. **`toolHasEvidence` payload gaps.** `fetch_public_commitments` returns `commitments/filing` and
   `query_compute_knowledge` returns `concept` (`independent-review.md:90-113`); neither matches `:116-124`, so a
   successful call can be judged ungrounded. R1/R3 must use `evidenceProfile.completeness`, not raw
   `toolHasEvidence`.
10. **Metadata/phase semantics.** `completeRun` maps `assessmentTask.status==="waiting-for-evidence"` to phase
    `waiting` (`:180-186`); a delivered answer with waiting metadata displays as waiting. Add `delivery.mode` to the
    run record or only set `assessmentTask` when no answer is delivered.
11. **Audit/telemetry.** For `unclear` + no tools the final `intent` is `"none"` (`:478-481`), losing prompt intent;
    add `promptIntent`. Adding full `evidenceProfile` to audit duplicates tool payloads (`:496-501`); log counts only.
12. **Session memory.** Delivered-with-caveat answers are stored (`:490,692`) including the caveat; store the model
    answer plus a compact `delivery.mode` marker, not the full caveat, to avoid polluting the next turn.
## 7. Suggested order
1. R1 external predicate + §4.4 relocation (fixes B1; keeps the three external cases closed).
2. R2 what-if self-contained exception (fixes A1/D1; keeps draft-based what-if fail-closed).
3. R3 terminal/failed-tool preservation with `meaningfulFigures` (fixes C2/F2; keeps the prose-only test).
4. Add `evidenceProfile`/`claimFindings`/`delivery`, projection statuses, stream reset, then the test matrix.
5. Only afterwards consider Agent B’s claim verifier for authority/claimWarnings; delivery must not depend on it to
   stop replacing correct answers.
