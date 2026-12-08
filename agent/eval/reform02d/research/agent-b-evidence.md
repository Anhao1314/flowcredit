# REFORM 02D / Agent B — claim-level evidence & calculation verification

Read-only research. No production edits, no deploy, no paid calls. All line numbers are from HEAD (working tree clean).
The defect is confirmed at `agent/src/harness/risk-agent.js:113-126` (`toolHasEvidence`): a call-level boolean built from
`answer`/`status`/`valid`, not from the claims in the answer. It is consumed as authority at `risk-agent.js:643,899` and as
the delivery gate at `risk-agent.js:247-253,274-282,319-336`; the only number check is `unsupportedNumbers`
(`risk-agent.js:95-105`) over `numericTokens`/`scaledVariants` (`risk-agent.js:79-92`).

## 1. Evidence taxonomy mapped to existing fields/sources

Use two axes, one vocabulary: `kind` (where the value came from) plus the already-published verification `tier`
(`agent/src/evidence-status.js:24-39`: reported / documented / attested / independently_verified / simulation). Do not mint a
parallel evidence vocabulary; `evidence-status.js:91-121` already discloses declared-vs-verified.

| Requested class | Existing source and exact shape | file:line | Existing tier |
|---|---|---|---|
| USER_PROVIDED | Prompt text; `assess_draft`/`assess_prompt` `merged` draft; `attach_evidence` draft; `study_business_question` `operatingLedgers` | `risk-tools.js:135-154,291-320`; `business-research.js:189-230` | reported / documented (uploaded) |
| PUBLIC_DOCUMENTED | `lookup_public_company.facts[]`: `{field,label,concept,value,unit:"USD",periodEnd,form,filed,lateFiling,fiscalYear,fiscalPeriod,sourceUrl}`; `missing[]` lists absent concepts | `connectors/sec-edgar.js:218-225,229-240`; tool `risk-tools.js:325-340` | documented |
| PUBLIC_DOCUMENTED (text) | `fetch_public_commitments.commitments{aggregateCommittedSpendUsd, twelveMonthCommittedSpendUsd, liquidityUsd, asOfDate, sharesOutstanding, snippets}`; explicit nulls initialized | `connectors/sec-filings.js:146-189,407-421` | documented, weaker (note in payload) |
| PUBLIC_DOCUMENTED (discovery) | `search_filing_texts.results[]` `{cik,name,ticker,form,filed,accession,url}`; `verify_credit_events.candidates[]` `{verified,eventType,eventDate,snippet,accession,sha256}` | `sec-filings.js:390`; `risk-tools.js:421-471` | documented proposal |
| TOOL_OBSERVED | `what_if` `{baseline,after,delta,authoritative}`; `assess_draft` payload `{TAI,CCI,riskGrade,decisionStatus,capitalStructure,...}`; `query_governance_events.events[]`; `query_compute_knowledge.concept.facts[]` | `risk-tools.js:156-200,51-81,472-491,711-735`; `knowledge/compute-graph.js:127-197` | computed/observed |
| COMPUTED | `assess_public_company.draft.revenueUsd = fact.value/months` + `derived{months,basis}`; `capitalStructure.score`; `commitmentCoverageConservativeX = liquidity ÷ 12m commitments`; panel factors | `risk-tools.js:95-130,355-365`; `sec-filings.js:192-196`; `research/panel.js:92-134` | computed (with inputs) |
| MODEL_INTERPRETATION | Final answer prose; `outcome.label`/`reason` in `operating-hypotheses.js`; `alternativeExplanation`, `decisionChangingFact` | `risk-agent.js:638-645`; `business-research.js:142-168,226-230` | none — must stay labeled |
| HYPOTHESIS | `study_business_question.hypotheses[]` `{id,label,status:"supported"\|"weakened"\|"unresolved",reason,nextEvidence}` | `operating-hypotheses.js:21-66`; `business-research.js:222-229` | none — cannot ground a fact |
| UNKNOWN | `lookup.missing[]`; `assess_public_company.missingInputs[]`; `validate_draft.missingInputs[]`; failed calls `{ok:false,code}`; explicit payload nulls | `sec-edgar.js:207-215,229-240`; `risk-tools.js:366`; `risk-agent.js:319-336`; `sec-filings.js:150-153` | unknown (absence ≠ zero) |

Two current mismatches drive the false negatives/positives: `toolHasEvidence` never looks at `facts` provenance fields
(period/form) and never sees `commitments`, `results`, `candidates`, `concept`, `chains`, `overview`; conversely it treats
`answer` (`risk-agent.js:116`), `status:"insufficient-evidence"|"needs-evidence"` (`:122`) and `valid:true` (`:124`) as evidence.

## 2. Minimal data shapes

### 2.1 `evidence-profile/v0.1` (built once per turn from `toolCalls` + prompt; pure, no network)

```js
{
  version: "evidence-profile/v0.1",
  atoms: [{
    id: "e1",                        // "e<step>-<n>"; user atoms "u<n>"
    kind: "user" | "public-fact" | "tool-observation" | "computed" | "hypothesis",
    tier: "reported" | "documented" | "attested" | "computed" | null,
    tool: "lookup_public_company", step: 1,
    field: "revenueUsd", label: "Revenue",
    value: 1234000000, unit: "USD",          // null only for text-only atoms
    period: { end: "2025-09-30", form: "10-Q", filed: "2025-11-05" } | null,
    entity: { ticker: "CRWV", cik: 1769628, name: "CoreWeave, Inc." } | null,
    basis: "raw" | "monthly-equivalent" | "ratio" | "delta" | "statistic" | "snippet",
    inputs: ["e0"] | null,                   // computed atoms only
    precision: 2,                            // significant decimals as published
    snippet: "…committed spend of $12.3 billion…" | null,
    sourceUrl: "https://data.sec.gov/…" | null
  }],
  nullFields: [{ field: "twelveMonthCommittedSpendUsd", tool: "fetch_public_commitments", step: 2 }],
  missing:    [{ field: "netIncomeUsd", tool: "lookup_public_company", reason: "concept-not-present" }],
  calls:      [{ step: 1, name: "lookup_public_company", ok: true, atoms: 6 }],
  failures:   [{ step: 2, name: "verify_credit_events", code: "FILINGS_CONNECTOR_UNAVAILABLE" }],
  completeness: "empty" | "partial" | "complete"   // partial = a failed call or any nullField/missing
}
```

`hypothesis` atoms are carried for labeling only and are excluded from numeric matching; `tier:null` is never grounding.

### 2.2 `claimFindings` (one entry per extracted numeric claim; non-numeric sentences get at most one boundary entry)

```js
{
  id: "c1", text: "本季度收入 12.3 亿美元", span: [42, 58],
  claim: { value: 1230000000, unit: "USD", period: "2025Q3", scope: "group",
           op: "level" | "ratio" | "delta" | "sum" },
  status: "verified" | "unverified" | "contradicted" | "interpretation" | "hypothesis",
  rule: "value+unit" | "period" | "scope" | "null-to-zero" | "reproducibility" | "boundary" | "conflict",
  evidenceId: "e1" | null,
  checks: [{ rule: "value", status: "pass", detail: "10-Q 2025-09-30 12.34e8, tolerance ±2%" }],
  severity: "blocking" | "warning" | "info"
}
```

Delivery rule: `contradicted` and blocking `unverified` downgrade `authority` from `tool-backed-explanation` (keep the
existing three values; no new enum) and populate `claimWarnings` for backward compatibility; `interpretation`/`hypothesis`
never downgrade. Findings are additive fields on the agent result; `projectAgentResponse` must explicitly whitelist a summary
if clients need it (`finch-chat.js:89-136` currently drops unknown fields, which is safe by default).

## 3. Verification rules

| # | Rule | Grade | Mechanism / boundary |
|---|---|---|---|
| R1 | value + scale | mechanical w/ unit lexicon | Parse token with nearest unit token: 千/万/亿/万亿, K/M/B/T, million/billion/trillion, `x`/倍. Canonicalize, compare with `abs(claim-atom) <= max(2% atom, 0.5×last-digit)`. **Delete naked `scaledVariants` matching**: it accepts 1e8 for a 1e9 atom because `1e9/1e9 = 1` (`risk-agent.js:84-92`). No unit token ⇒ `unknown-scale`, never verified. |
| R2 | unit/currency | mechanical detect; conversion **not feasible** | Atoms are USD only (`sec-edgar.js:220`, `intake-v03.js:33,52`); percent fields carry `Pct`/`percent` (`intake-v03.js:48-64`). Claim in RMB/HKD/人民币 ⇒ `unverified-currency`; no FX source exists. Percent: atom ratio 0..1 vs claim `%` test both `v` and `v/100`; `pp` vs `%` mismatch ⇒ warning. |
| R3 | period | mechanical (explicit) / heuristic (relative) / not feasible (implicit) | Lexicon 季度/Q1-Q4→10-Q, 年度/全年/FY→10-K, dates `YYYY-MM[-DD]`. Mechanical when atom has `form/periodEnd` (`sec-edgar.js:221`). The claim’s own period token conflicting with the matched atom’s form/periodEnd ⇒ `contradicted` (prefer another atom if one matches). “本季度/上季度/去年同期” needs an anchor; no anchor ⇒ `unknown`, warning only. |
| R4 | entity / scope | mechanical (ticker/name) / heuristic (alias) / scope **not feasible** without segment data | Match atom `entity.ticker|name` (`sec-edgar.js:231`) against prompt/answer. A number attributed to company B can never borrow an atom of company A; if B has no atom ⇒ `unverified`. Scope cue `其中/占比/业务/分部/segment/% of` with a numeric claim but only company-level atoms ⇒ blocking `unverified-scope`. CONCEPT_MAP is consolidated only (`sec-edgar.js:33-53`), so segment attribution is not observable. |
| R5 | null-to-zero | mechanical (explicit null) / unknown (absent) | Empty `commitments` fields are explicit nulls (`sec-filings.js:150-153`); `missing[]` is “concept not filed” (`sec-edgar.js:207-215`). Claim `0/零/没有/无` on an explicit-null field ⇒ `contradicted`. Field absent because the connector was never called/failed ⇒ `unverified`, not contradiction. |
| R6 | calculation reproducibility | mechanical (structured) / heuristic (prose) / not feasible (multi-step) | Auto-derive a closed ratio set from atom pairs (gross/net/operating margin, net debt, growth, coverage, monthly equivalent) with `inputs`; an answer matching a derived atom is `verified` with `evidenceId` of the derived atom. Explicit `A ÷ B = C` or a `calculate`-style expression is re-evaluated by the shared evaluator (§5). Free-form multi-step reasoning ⇒ `unverified-derivation`, warning. |
| R7 | rounding/precision | mechanical | Tolerance keyed to the token’s last significant digit (“约 12.3 亿” = 1.23e9 ±0.05e8). Never float equality. |
| R8 | explanation boundary | heuristic; causality **not feasible** | Causal/forward markers 因为/由于/意味着/预计/将/可能/说明/because/implies/expect ⇒ finding `status:"interpretation"`, severity info; its numbers are still checked individually. Never fail a causal sentence for lacking a tool. |
| R9 | identifier exclusion | mechanical | Exclude years `19xx/20xx`, ISO dates, `10-K/10-Q`, CIK, accession `000…`, sha256, page numbers, tool names from numeric claims (current `numericTokens` counts all of them). |
| R10 | cross-tier conflict | mechanical | Same `field` with different values in user vs tool atoms ⇒ `conflict` warning; tool atom wins for verification; surface both. |

Not feasible in 02D: entity alias resolution beyond exact/substring, segment attribution, currency conversion, causal
verification, multi-step arithmetic with unstated operands, and reading tables where a cell’s period binding is only visual.

## 4. Five counterexamples and verifier behavior

**A. Tool returns real revenue, model invents profit.** Facts: `e1 revenueUsd=1.0e9 (10-Q, 2025-09-30)`;
`netIncomeUsd` in `missing[]` (`sec-edgar.js:207`). Answer: “收入 10 亿美元，净利润 10 亿美元。” Today `scaledVariants`
maps token `10` to `1e9/1e8` (`risk-agent.js:86-91`) and the profit passes with `tool-backed-explanation`. New: R1 parses
`10 亿 = 1e9`; revenue claim matches `e1` (verified); profit claim has no `netIncomeUsd` atom ⇒ `unverified` blocking,
`evidenceId:null`, reason “no atom for netIncomeUsd”; authority downgraded, `claimWarnings` keeps the old shape.

**B. null → 0.** `fetch_public_commitments` returns `commitments` with `twelveMonthCommittedSpendUsd:null`
(`sec-filings.js:150-153`) because no sentence matched (`sec-filings.js:171-178`). Answer: “未来 12 个月承诺支出为 0。” New: R5 sees
`nullFields[].field === twelveMonthCommittedSpendUsd`, claim value 0 ⇒ `contradicted`, rule `null-to-zero`, blocking.
If the filing was never found (`filing:null`, `commitments:null`, `sec-filings.js:400`), the field is absent ⇒
`unverified` (“tool returned no value”), not a contradiction. Either way the current combined-call false positive
(`risk-agent.js:274-282` early return) disappears.

**C. annual → quarter.** `e1 revenueUsd=9.0e9, form:"10-K", periodEnd:"2025-12-31"` (`sec-edgar.js:218-225`). Answer:
“本季度收入 90 亿美元。” R1 passes (`90 亿 = 9e9`) but R3 sees the 季度 cue vs `form:"10-K"` ⇒ `contradicted`, rule
`period`, detail “annual value presented as quarter”. For `assess_public_company`, the payload also contains the
monthly-equivalent `draft.revenueUsd = 9e9/12` (`risk-tools.js:106`); the verifier prefers the raw `facts[]` atom and records
`basis:"raw"`. If the answer says “月均收入 7.5 亿美元”, it matches a derived atom `basis:"monthly-equivalent"`,
`inputs:["e1"]` and R6 reproduces `9e9/12` mechanically. Raw and derived atoms are both kept, never one silently substituted.

**D. group → segment.** Profile has only company-level revenue (`sec-edgar.js:33-53` has no segment members). Answer:
“GPU 云业务收入占比 60%。” R4 detects scope cue `业务…占比` plus numeric claim 60 and no segment atom ⇒ blocking
`unverified-scope` (60 has no atom either). The honest answer “分部数据未披露” contains no numeric claim and produces no
finding, so the rule does not punish a correct refusal. Current behavior: `namesEntityOrFigure` misses mixed-case names
(`risk-agent.js:137-146`), so the same answer can be delivered with zero tools.

**E. Partial tool failure.** `lookup_public_company` succeeds, `verify_credit_events` returns
`{ok:false,code:"FILINGS_CONNECTOR_UNAVAILABLE"}` (`risk-tools.js:436`). Answer cites revenue and “已核实破产事件”.
Profile: `e1` revenue; `failures:[{tool:"verify_credit_events",code}]`; `completeness:"partial"`. R1 verifies revenue;
the non-numeric verification assertion is mapped to the failed family (`verify_credit_events|candidates`) by a fixed
tool-verb table ⇒ `unverified` warning/blocking, `evidenceId:null`. `run_quant_research` is the same case inside one tool:
it returns `ok:true` with `steps[]` carrying per-step `ok/code` (`workflows/quant-research.js:115-137`); only successful
steps emit atoms, so a claim about a failed calibration step (e.g. base rate) is `unverified` and `completeness:"partial"`.
Delivery keeps `ok:true` for compatibility but adds `evidenceProfile.failures` + findings; no silent `failure` change.

## 5. Calculation primitives and the `calculate` question

A restricted deterministic evaluator **does now exist**: `agent/src/calculation.js` (untracked at research time,
`flowcredit.calculation/v0.1.0`, 148 lines). API: `evaluateExpression(input)` → `{ok, expression, value, normalized, version}`,
throwing `CalculationError` with codes `EMPTY_EXPRESSION|EXPRESSION_TOO_LONG|UNSUPPORTED_TOKEN|EXPRESSION_TOO_COMPLEX|
MALFORMED_EXPRESSION|EXPRESSION_TOO_DEEP|DIVISION_BY_ZERO|NON_FINITE_RESULT`; `equationsMatch(left,right,tolerance)` compares
reals. Grammar (`calculation.js:24-118`): numbers (including `1e9` notation), `+ - * /`, parentheses, unary sign, postfix
`%` (=/100), `×`/`÷` aliases, commas stripped; caps 500 chars / 100 tokens / depth 20; no `eval`, `Function`, property access
or identifiers. It is **not registered** as a tool and has no tests; the untracked prototype `agent/src/evidence-profile.js`
imports it, but neither module is imported by `risk-agent.js` delivery or any test (grep). It has no
`@ref` atom resolution, no unit suffixes (万/亿/K/M/B), no `usedRefs`/`steps`.

Reuse plan: keep `agent/src/calculation.js` as the single evaluator; R6 substitutes each `@id` with the atom `value` and
applies the claimed unit before calling it, then compares with `equationsMatch`. Do not add a second parser. The minimal
extension is an optional `refs` argument (or a pre-substitution pass in the verifier); the existing caps and fail-closed
errors are the security boundary. Existing domain primitives stay as `computed` atom sources, not re-implemented:
`publicDraftFromLookup` division (`risk-tools.js:98-126`), capital structure (`risk-tools.js:355`), commitment coverage
(`sec-filings.js:192-196`), `what_if` deltas (`risk-tools.js:189-193`), panel factor formulas (`panel.js:92-134`), and the
crude `scaledVariants` (`risk-agent.js:84-92`), which R1 replaces.

**A new `calculate` tool is still not justified for the 02D MVP.** The evaluator exists, but exposing it as a user-visible
tool expands the already-large 24-tool registry (22 base + 2 extended; probe comment `agent/eval/reform02c/tool-probe.mjs:3`),
requires an intent/family entry (`risk-intents.js:69-94`), and the prompt already forbids recomputation
(`llm/risk-prompt.js:17`). The verifier can use `evaluateExpression` internally for structured claims and auto-derive the
closed ratio set. Add the tool only if eval shows legitimate multi-operand user arithmetic that no existing tool covers;
`what_if` already covers scenario arithmetic (`risk-tools.js:156-200`).

If extended for R6, the accepted surface should stay: `NUMBER (unit)? | '(' expr ')' | '@REF'`, with `unit ∈
{% , 万, 亿, 千, K, M, B}` as decimal multipliers, `REF` an atom id, and limits at least as strict as the current ones
(500 chars, 100 tokens, depth 20). Output: `{ok:true, value, unit, usedRefs, steps}` or `{ok:false, code}`. Tests for
`agent/test/calculation.test.js` (none exist today): precedence `2+3*4=14` and `(2+3)*4=20`; unary minus; `%` postfix
`15%*200=30`; `×`/`÷` aliases; `1.5e3`; division by zero; unbalanced parens; 501 chars; non-finite result; `equationsMatch`
tolerance; unknown ref; and a source grep asserting no `eval`/`Function` in the module.

**Concurrent untracked prototype (observed at research time).** `agent/src/evidence-profile.js` (357 lines) already defines
the seven `EVIDENCE_TYPES`, `buildEvidenceIndex`, and `verifyClaims` (code/severity findings plus a summary profile) and
imports `calculation.js`. Deltas vs this spec: it still matches numbers through `scaledVariants`
(`evidence-profile.js:62-72,300-304`), so R1 false positives remain; `substantive()` still accepts a bare `answer`
(`:87-102`); `commitments` is an object, so `Array.isArray(result.commitments)` never fires and `verify_credit_events.candidates`
/ `query_compute_knowledge` are unchecked (`:88-100`); `nullFields` are collected but never produce a null-to-zero
contradiction (`:143-174,286-340`); period checks require an explicit 10-Q/年份/Q token (`:233-250`); and there is no
entity-attribution or `claimFindings` shape. Treat it as a partial implementation to reconcile, not a conflicting design.

## 6. Tests, integration points, risks

**Tests (all offline, no paid calls).** New `agent/test/evidence-verifier.test.js`: R1 unit lexicon + rounding; R1 wrong
scale (`1e9` atom vs “1 亿” ⇒ contradicted, currently verified by `scaledVariants`); R3 annual-as-quarter; R4 segment cue;
R5 explicit null vs absent field; R6 monthly-equivalent reproduction; R9 year/date/accession exclusion; R8 causal sentence
stays `interpretation`. Extend `agent/test/risk-assistant.test.js` and `reform-01.test.js` with scripted-client versions of
A–E. New false-negative cases: `fetch_public_commitments`, `search_filing_texts`, `verify_credit_events`,
`query_compute_knowledge` payloads must ground a matching claim in `deliver` (today they hit `UNGROUNDED_ANSWER`).
New false-positive cases: `status:"needs-evidence"` alone, `validate_draft valid:true` alone, and `study_business_question`
with empty `evidence[]` must not yield `tool-backed-explanation`. Keep the existing `reform-01` assertion that unsupported
numbers downgrade authority and populate `claimWarnings` (`reform-01.test.js:242`). Add the `calculation.js` suite and
no-eval source check (§5). Regression: full `node --test agent/test/*.test.js`.

**Integration points in delivery.** (1) New pure module `agent/src/harness/evidence-verifier.js` (or extend the untracked
`agent/src/evidence-profile.js` exporter) exporting
`buildEvidenceProfile(toolCalls, prompt)`, `verifyClaims(answer, profile)`, `groundingOf(call)`, `evaluateArithmetic`.
(2) `risk-agent.js:113-126`: keep the name as a thin wrapper over `groundingOf(call).atoms.length > 0`, removing
`answer`/`status`/`valid` from the predicate. (3) `risk-agent.js:250-253`: `groundedAnswer` requires atoms, and the
`studyAnswer` early return additionally requires `result.evidence?.length || result.operatingLedgers` (a `needs-evidence`
answer with empty evidence is not grounding). (4) `risk-agent.js:274-282`: gate on `profile.completeness === "empty"`, not
on any call-level boolean. (5) `risk-agent.js:319-336`: `succeeded`/`usableTools` = calls with atoms. (6) `risk-agent.js:482-489`
and `:686-690`: replace the `unsupportedNumbers` block with `verifyClaims`; emit `claimWarnings` from blocking/warning
findings and downgrade `authority` as today. (7) `risk-agent.js:643,899`: derive authority from findings, not
`toolCalls.some(toolHasEvidence)`. (8) Audit already stores `toolCalls` (`risk-agent.js:492-501`); add only profile counts
to avoid doubling payload size. (9) If clients must see findings, extend `projectAgentResponse` (`finch-chat.js:89-136`);
otherwise they stay in the raw agent/audit result.

**Residual gate gap (not solved here).** `namesEntityOrFigure`/`requiresToolEvidence` (`risk-agent.js:137-158`) still let a
mixed-case company name with no digits skip the tool gate entirely; the verifier only runs on what was produced. Fixing
that is a separate routing change, but it means “zero tools ⇒ zero findings” must be paired with the existing
`UNGROUNDED_ANSWER` gate, not replaced by it.

**Risks / false positives.** (a) Unit lexicon gaps and rounding: default to `unknown`, never `contradicted`, when the unit
is ambiguous. (b) Percent vs percentage points and ratios (0.6 vs 60%). (c) Markdown tables: cell-to-period binding is
visual; start with token-level checks and treat period conflicts in tables as warnings. (d) Multi-period sums/aggregates
(“过去四个季度合计”) are not single atoms ⇒ `unverified-derivation`, warning, unless the closed derivation set covers them.
(e) User vs tool conflict is common and legitimate (restated/period differences) ⇒ R10 warning, tool preferred, never
silent. (f) Segment/scope cues can over-trigger on “其中” used rhetorically; keep blocking only when a number is present.
(g) Negative/direction wording (“下降 30%”) needs magnitude+direction parsing, not sign comparison. (h) Deterministic-chat
templates and tool-notes contain example numbers and thresholds; run findings only for `modelUsed:true` answers or mark them
info, otherwise the verifier will flag its own templates. (i) Identifier-heavy payloads (CIK, accession, sha, page counts)
must be excluded at atom-extraction time, not at comparison time. (j) New fields are additive; `projectAgentResponse`
already drops them, so no API break, but also no client visibility until explicitly forwarded.
