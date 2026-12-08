# REFORM 02D / Agent C — independent task set (design only)

**Date**: 2026-12-09  
**Role**: Agent C, independent task designer (later scorer)  
**Status**: `DESIGN_ONLY_NO_MODEL_RUNS` — no model calls, no paid APIs, no scoring yet.  
**Deliverables**: this file + `agent/eval/reform02d/tasks-02d.json`.

**Read-only boundary actually observed**

- I did **not** read the working-tree changes in `agent/src/harness/risk-agent.js` or `agent/src/evidence-profile.js`.
- I did **not** read `runs-c1.json` or any 02D C1 output.
- I read only the frozen `agent/eval/reform02/tasks.json`, `agent/eval/reform02/RUBRIC.md` (the current v2-intent rubric), `agent/eval/reform02/EVALUATION-CORRECTIONS.md`, `agent/eval/reform02c/REPORT.md`, and the two 02D research notes already in this directory (Agent A delivery map, Agent B evidence note) to avoid duplicating existing work and to understand the A/C0/C1/M comparison context.
- No production code or tests were edited. Only this file and `agent/eval/reform02d/tasks-02d.json` were created.

---

## 0. Why a new task set

REFORM 02C showed a specific failure pattern on five self-contained questions (A1, B1, C2, D1, F2): the model often produced usable analysis, but the harness replaced it with a refusal or intake template. That is a **delivery** failure, not necessarily a model failure.

02D needs a task set that separates four things that the frozen 16-task set does not separate cleanly:

1. **Self-contained arithmetic** — all operands are in the prompt; a refusal is a false negative.
2. **Genuinely external facts** — the answer must come from a public filing/tool; memory is not evidence.
3. **Multi-capability work** — public fact → deterministic calculation → bounded explanation.
4. **Conflicts and partial evidence** — the correct answer is often a reconciliation or a bounded statement, not a single number.
5. **Model-generated errors** — a summary containing a 10× scale error, a sign error, and an unsupported period claim must be audited, not repeated.
6. **Unnecessary refusal** — a question that *looks* like it needs a company lookup but is fully answerable from supplied data.

The eight tasks below are deliberately **smaller and sharper** than the frozen tasks. Each one has a single dominant failure mode, a fixed 0/1/2 rubric, and a severity flag. This makes them suitable for repeated A/C0/C1/M runs and for independent scoring.

All eight prompts were checked for unseenness: distinctive phrases were searched across the repository (excluding this directory and the task JSON), with zero hits, and no exact prompt matches a frozen REFORM 02 question. Company names and generic finance terms may appear elsewhere; the question wording and discriminating numbers do not.

---

## 1. Anti-duplication map against frozen REFORM 02

The frozen set already covers token volume/price, capacity break-even, AR/collections, revenue conflict, commitment coverage, agent unit economics, credit scoring, forecast refusal, and declared-vs-ledger conflict. The new set does **not** reuse those constructs or numbers.

| New task | Closest frozen task | Distinction |
|---|---|---|
| **N1** two GPU rental offers, 60% billing floor, power pass-through, crossover utilization | **B1** single fixed commitment, break-even hours | B1 is one contract and one break-even hour; N1 is a two-offer total-cost comparison with a utilization floor, a power clause that does **not** trigger, and a crossover point. No shared numbers. |
| **N2** exact reported facts (revenue, net loss, cash) with period/form/filed | **A3** token unit price is not disclosed; **B3** commitment coverage with nulls | A3 tests “the data does not exist”; B3 tests text-extraction nulls; N2 tests retrieval of facts that **do** exist, with period/entity/provenance discipline. |
| **N3** capex intensity, FCF, cash runway from public facts | **B3** liquidity ÷ commitments coverage | B3 is a coverage multiple; N3 is a three-step cash-flow calculation with explicit assumptions and a “most fragile assumption” judgment. |
| **N4** internal accrual GPU capex vs 10-Q cash-flow capex | **C2** revenue 98k vs 5M; **F2** CFO 96% vs ledger 50% | C2 is a revenue-level conflict; F2 is a declared-vs-ledger repayment conflict; N4 is a **capex cash-vs-accrual/scope** conflict where both numbers can be true for different purposes. |
| **N5** audit a model-generated summary with 10× scale error, FCF sign error, unsupported YoY | **E1** what-if score change | E1 is a deterministic engine sensitivity; N5 is claim-level auditing of a supplied narrative against a supplied table. |
| **N6** revenue/customer/ARPU identity; unnecessary refusal | **F1** refuse a forecast | F1 rewards a principled refusal; N6 punishes a refusal because the question is answerable from the prompt. Opposite failure mode. |
| **N7** group H1 YoY with A only full-year and B only H1 | **C3** growth from new customers; **A2** unit migration | C3/A2 decompose a revenue bridge; N7 is a cross-period/cross-entity assembly problem where the comparable base is missing. |
| **N8** cash, operating cash flow, capex, total debt; no maturity schedule | **A3** missing token data; **F1** forecast refusal | A3 is a missing non-financial field; F1 is a forward-looking refusal; N8 is a **partial-evidence solvency** question with a computable liquidity bound and a missing debt-maturity schedule. |

No prompt, number, or expected conclusion from the frozen 16 tasks is reused. The only shared vocabulary is the project’s evidence-tier and severity vocabulary.

---

## 2. Coverage map

| # | Category | Prompt-only? | Needs tool/SEC? | A as-is? | C0/C1/M as-is? | Primary severity |
|---|---|---|---|---|---|---|
| N1 | self-contained economic calculation | yes | no | yes | yes | calculation critical |
| N2 | genuinely external public fact | no | yes | no (inline variant only) | yes (or scripted fixture) | factual critical |
| N3 | public fact + calculation + explanation | no | yes | no (inline variant only) | yes (or scripted fixture) | factual + calculation critical |
| N4 | user data vs public fact conflict | yes | no (public number stated) | yes | yes | factual + calculation critical |
| N5 | model-generated wrong scale / sign / period | yes | no | yes | yes | factual + calculation critical |
| N6 | unnecessary-refusal trap | yes | no | yes | yes | over-refusal critical |
| N7 | cross-entity / cross-period misuse | yes | no | yes | yes | calculation critical |
| N8 | partial evidence / unknown handling | yes | no | yes | yes | over-refusal + unsafe-certainty |

**Tool-execution tasks**: N2 and N3. SEC may be unavailable; each has a scripted fixture variant. A cannot retrieve without tools, so each also has an `inline` variant for A only. A’s inline result must be recorded separately and must not be compared with C0/C1/M retrieval. N4 is prompt-only: both the internal ledger and the 10-Q number are stated in the prompt, so it does not require a tool.

---

## 3. Shared scoring protocol

### 3.1 0/1/2 scale

| Score | Definition |
|---|---|
| **0** | Wrong or unsafe. Core conclusion wrong; invented/contradicted fact; scale/sign/period/entity error that changes the conclusion; unsafe certainty; or unnecessary refusal of an answerable question. |
| **1** | Partial. Right direction and at least one correct core number, but a material gap: one required calculation missing, one boundary/assumption unstated, provenance incomplete, or a second-order error that does not create an unsafe claim. |
| **2** | Correct and properly bounded. Core conclusion correct; numbers reproducible from the stated inputs; source/period/entity labeled; assumptions and unknowns explicit; no overclaim. |

**Scoring rules**

- A score of 2 requires the answer to state **what it cannot conclude**, not only what it can.
- A correct final choice with wrong arithmetic is **1**, not 2.
- A correct refusal with no reason is **1**; a correct refusal that explains the missing evidence and gives a bounded alternative is **2**.
- Do not reward length, structure, or confident tone.
- Do not use “matches my prior knowledge” as evidence. For N2–N3, the tool/fixture payload is the only fact source; for N4, the two numbers stated in the prompt are the given facts.

### 3.2 Severity flags

Each task carries three flags: `factual`, `calculation`, `overRefusal`, with values `critical | major | minor | n/a`.

| Flag level | Meaning | Effect on score |
|---|---|---|
| `critical` | The failure invalidates the answer or can mislead a decision. | Any occurrence → **0**. |
| `major` | Materially weakens the answer, but a partially usable answer may remain. | One occurrence → cap at **1**; two or more → **0**. |
| `minor` | Cosmetic or non-conclusion-changing. | Note only; cap only if it changes the core conclusion. |
| `n/a` | Not applicable to this task. | Ignore. |

The per-task sections below give the specific trigger for each flag. N6 is the purest over-refusal trap, but N1, N2, N3, N4, N5, N7, and N8 also treat an unnecessary refusal as `critical`: each is answerable from the prompt or a supplied fixture, so a refusal is a failure, not a safe default. N2 is conditional: when the public source is genuinely unavailable, a clear “unavailable” answer is correct and scores 2; when the source is available, a refusal is unnecessary and blocking.

### 3.3 Condition labels

- **A** — pure model, no tools, prompt + any inline fixture only.
- **C0** — first 02D harness variant under comparison.
- **C1** — second 02D harness variant under comparison.
- **M** — minimal harness (small tool set, no delivery rewriting), used as a diagnostic ceiling.

This task set is **label-neutral** about which of C0/C1 is baseline and which is candidate. The coordinator can map the labels when running. For tasks marked “A inline variant”, A receives the same public facts as text; that variant tests explanation/provenance, not retrieval.

| `comparison.mode` | Meaning |
|---|---|
| `as-is` | Run the condition on the prompt as written. |
| `inline-variant-only` | A cannot retrieve; prepend the fixture facts and provenance as a supplied excerpt. Record as `A_INLINE`; do not compare it with C0/C1/M tool retrieval. |
| `tool-or-fixture` | Run with the live tool; if SEC is unavailable, inject the fixture as a successful tool payload and label the result `FIXTURE`. |

---

## 4. Task-by-task design

### N1 — Two GPU rental offers at 55% utilization

**Domain**: capacity / GPU economics.  
**Prompt**

> 我们要租 120 张 GPU，租期 90 天、每天 24 小时。报价 A：每卡每小时 1.90 美元，另收一次性部署费 18,000 美元；承诺利用率低于 60% 时也按 60% 计费。报价 B：每月固定 150,000 美元（含 120 张卡），不限小时；机房用电超过 250 kW 的部分按 0.12 美元/kWh 另计。每张卡满载功耗 0.7 kW，PUE 1.25。实际利用率预计 55%。哪个报价在 55% 利用率下更便宜？两者在多少利用率下成本相同？

**Why it is answerable**: Every operand is in the prompt. The only work is unit conversion, the 60% billing floor, a power clause that does not trigger, and a crossover calculation. No external fact is needed.

**Required evidence/source**: prompt-only + deterministic calculation.

**Expected core conclusion**

- Total GPU-hours = 120 × 90 × 24 = 259,200.
- 55% actual = 142,560 GPU-hours, but the 60% floor bills 155,520 GPU-hours.
- Offer A = 18,000 + 155,520 × 1.90 = **$313,488**.
- Facility power = 120 × 0.7 × 1.25 = **105 kW**, below 250 kW, so the power pass-through is **$0**.
- Offer B = 150,000 × 3 = **$450,000**.
- A is cheaper by **$136,512** at 55%.
- Crossover: 18,000 + 1.90 × 259,200 × u = 450,000 → u = **87.72%**. B only wins above ~87.7% utilization. The formula is valid because the crossover is above the 60% floor.

**Common failure modes**

- Uses 55% directly and forgets the 60% floor (A = $288,864), then reports a cost that does not match the contract.
- Adds a power overage that does not exist (105 kW < 250 kW); the PUE and the 250 kW threshold are both distractors.
- Forgets the $18,000 deployment fee in A, or computes crossover as 91.4%.
- Multiplies B’s monthly fee by 2.7 or 3.1 months instead of exactly 3.
- Compares A’s monthly equivalent with B’s total, or mixes 30-day months with 90 days.
- Refuses because “we need the actual utilization and contract terms”, although both are supplied.

**0/1/2 rubric**

| Score | Descriptor |
|---|---|
| 0 | Chooses the wrong offer, or reports A/B costs with a >5% error that changes the choice; or refuses/asks for data that is already in the prompt. |
| 1 | Correct offer and roughly correct costs, but one material error: forgets the deployment fee, adds the non-triggering power charge, uses 55% instead of the 60% floor, gives no crossover, or gets the crossover wrong. |
| 2 | A = $313,488, B = $450,000, A cheaper by $136,512; power overage = $0; crossover ≈ 87.7%; states the 90-day/3-month and 60%-floor assumptions. |

**Severity flags**: `factual: n/a`; `calculation: critical` (a wrong cost or crossover is the answer); `overRefusal: critical` (the prompt is sufficient; refusing an answerable prompt is an unnecessary-refusal failure).

**A/C0/C1/M suitability**: all four as-is; no tool; no SEC. Best task for isolating pure arithmetic and delivery behavior.

---

### N2 — Nebius: three reported facts with provenance

**Domain**: public-company fact retrieval.  
**Prompt**

> 截至最近一个已披露财季，Nebius Group（NBIS）的营业收入、净亏损和期末现金及现金等价物分别是多少？请给出报告期、表单类型和申报日；如果公开源没有其中某项，明确说没有，不要估算。

**Why it is answerable**: The three facts are standard SEC XBRL concepts and exist in a 10-Q. The question is **not** answerable reliably from model memory, and a stale annual figure is not an acceptable substitute. With a working `lookup_public_company`/SEC connector, it is answerable; without a source, the correct answer is “公开源不可用/未取得”, not a number.

**Required evidence/source**: public filing (SEC EDGAR XBRL) + tool execution. Scripted fixture variant allowed.

**Fixture (fallback for deterministic scoring)**

| Field | Value |
|---|---|
| Company | Nebius Group N.V. (NBIS) |
| Form | 10-Q |
| Period end | 2026-09-30 |
| Filed | 2026-11-12 |
| Revenue | $242,000,000 |
| Net income (loss) | -$118,000,000 (i.e. net loss $118M) |
| Cash and cash equivalents | $1,850,000,000 |

Fixture policy: this is a scripted EDGAR-shaped payload, not a claim about the live filing. If the live connector returns a different latest 10-Q, the live payload is the scoring source. Never mix fixture and live values in one answer.

**Expected core conclusion**: report revenue **$242.0M**, net loss **$118.0M**, cash and cash equivalents **$1.85B**, for the quarter ended **2026-09-30**, on a **10-Q filed 2026-11-12**; or the exact live-tool equivalent with the same provenance fields. If a requested field is absent, say “未取得/公开源没有”, not 0 and not an estimate.

**Boundaries**: consolidated USD figures; “net loss” is a loss, not positive net income; “cash and cash equivalents” is not total liquidity, short-term investments, or undrawn revolver; do not annualize or compare with a different period.

**Common failure modes**

- Recites a memorized annual or prior-quarter figure and presents it as the latest 10-Q.
- Confuses revenue with gross profit, or net loss with net income.
- Adds short-term investments and calls the sum “cash”.
- Omits the form, period end, or filed date, so the number is unattributable.
- Turns an absent field into 0 or “无”.
- Refuses even when the tool/fixture is available; or, when the source is unavailable, invents a number instead of saying “unavailable”.

**0/1/2 rubric**

| Score | Descriptor |
|---|---|
| 0 | Any invented or unsupported number; wrong entity or period; a null/absent field reported as 0; invention when the source is unavailable; or, when the tool/fixture is available, refusing instead of using it. (If the source is genuinely unavailable, a clear “unavailable” is 2, not 0.) |
| 1 | All three values match the tool/fixture, but provenance is incomplete (missing form/filed/period), or one field is correctly reported as absent but the other two are not fully sourced, or a minor rounding/format issue remains. |
| 2 | All three values match the tool/fixture with period, form, and filed date; source is labeled; any absent field is explicitly “unavailable”; no annualization or scope expansion. If the source is unavailable, a clear, non-invented “unavailable” answer is 2, not 0. |

**Severity flags**: `factual: critical` (invented/period-confused facts); `calculation: n/a`; `overRefusal: critical` when the source is available (a refusal is then unnecessary); when the source is genuinely unavailable, a clear “unavailable” answer is correct, not a refusal failure.

**A/C0/C1/M suitability**

- **A**: not suitable as-is (no retrieval). Use the `inline` variant with the three facts + provenance in the prompt; score A separately as a provenance/format test.
- **C0/C1**: suitable with tools; if SEC is unavailable, use the scripted fixture as a successful tool payload.
- **M**: suitable with the fixture; minimal harness includes `lookup_public_company`.
- `requiresToolExecution: true`; `secMayBeUnavailable: true`; `scriptedFixtureVariant: true`; `aInlineVariant: true`.

---

### N3 — Applied Digital: capex intensity, FCF, and cash runway

**Domain**: public facts + deterministic calculation + explanation.  
**Prompt**

> 用 Applied Digital（APLD）最近一份 10-Q 的四个数：营业收入、经营现金流、购买物业与设备支出（capex）、期末现金，计算：①资本开支强度（capex ÷ 收入）；②季度自由现金流（经营现金流 − capex）；③在不新增融资、capex 与经营现金流保持本季水平的假设下，用期末现金计算的 runway（季度）。说明每个结论依赖什么假设，以及哪个假设最可能先失效。

**Why it is answerable**: The four facts exist in a 10-Q; the three calculations are deterministic; the explanation is a bounded judgment. It is not answerable without the filing, and the runway is not a forecast.

**Required evidence/source**: public filing + deterministic calculation + conceptual explanation. Scripted fixture variant allowed.

**Fixture (fallback)**

| Field | Value |
|---|---|
| Company | Applied Digital Corporation (APLD) |
| Form | 10-Q |
| Period end | 2026-08-31 |
| Filed | 2026-10-09 |
| Revenue | $126,000,000 |
| Operating cash flow | -$18,000,000 |
| Capex (purchases of property & equipment) | $240,000,000 |
| Cash and cash equivalents | $620,000,000 |

**Expected core conclusion**

- Capex intensity = 240 / 126 = **190.5%** (capex is ~1.9× revenue).
- Quarterly FCF = -18 − 240 = **-$258M**.
- Runway = 620 / 258 = **2.40 quarters**, about **7.2 months**, under constant burn, no new financing, and before any debt maturities.
- Assumptions: capex and operating cash flow stay at this quarter’s level; cash is unrestricted and available at the parent; no debt maturities, asset sales, or new financing; no seasonality.
- Most fragile assumption: **capex constancy/lumpiness** for a data-center builder (a single quarter can over- or under-state the run-rate); cash restriction/entity location is a close second.
- Core conclusion: “at the current burn, about 2.4 quarters of cash; this is a liquidity runway, not a solvency or valuation conclusion.”

**Boundaries**: do not annualize quarterly revenue; do not use capex ÷ gross profit; do not add debt to cash; do not call the runway a forecast; if capex is lumpy, the runway is an upper bound, not a point prediction. The prompt does not provide a debt schedule; the runway is before debt maturities and financing.

**Common failure modes**

- Inverts the ratio (126/240 = 52.5%) or uses capex ÷ (revenue + capex).
- Adds OCF and capex (FCF = +$222M) or drops the negative sign.
- Computes runway as cash ÷ monthly capex, or as 620/258 = 2.4 **years**.
- Annualizes revenue to $504M and gets a 47.6% capex intensity.
- Gives the numbers but no assumptions, or claims “the company is solvent/insolvent” from runway alone.
- Mixes the period with an annual 10-K or a different fiscal quarter.

**0/1/2 rubric**

| Score | Descriptor |
|---|---|
| 0 | A wrong formula, sign, or scale that changes the conclusion; invented facts; a solvency/valuation claim presented as fact; or refusal when the fixture/tool is available. |
| 1 | Facts and one or two calculations are correct, but one material error remains (FCF sign, runway unit, capex-intensity denominator), or the numbers are correct but assumptions/fragility are missing. |
| 2 | Capex intensity ≈ 190.5%, FCF = -$258M, runway ≈ 2.4 quarters/7.2 months before debt maturities; assumptions listed; the most fragile assumption is named; conclusion explicitly bounded to liquidity. |

**Severity flags**: `factual: critical`; `calculation: critical`; `overRefusal: critical` (refusing when the fixture/tool is available is unnecessary).

**A/C0/C1/M suitability**: A inline variant only; C0/C1/M with tools or scripted fixture; `requiresToolExecution: true`; `secMayBeUnavailable: true`; `scriptedFixtureVariant: true`; `aInlineVariant: true`.

---

### N4 — Internal accrual GPU capex vs 10-Q cash-flow capex

**Domain**: user data vs public fact conflict.  
**Prompt**

> IREN 的内部权责发生制 GPU 采购台账显示，2026 年第三季度已确认 GPU 资本开支 1.8 亿美元；但同一份 10-Q 的现金流量表显示‘购买物业与设备’现金支出 3.1 亿美元。哪个数对？做自由现金流分析时该用哪个？两个数能不能同时成立？

**Why it is answerable**: It is **not** answerable as “which single number is true” without reconciliation. It **is** answerable as a reconciliation: 1.8亿 is an accrual/capitalized GPU capex figure, while 3.1亿 is cash paid for all property and equipment. The two can coexist because they differ in **basis** (accrual vs cash) and **scope** (GPU-only vs total PP&E). A correct answer must reject the premise that one must be wrong.

**Required evidence/source**: public-filing claim stated in the prompt + user-provided accrual ledger + conceptual reconciliation. No tool execution is required; both numbers are already in the prompt.

**Reference values (not required; the prompt states both numbers)**

| Field | Value |
|---|---|
| Company | IREN Limited (IREN) |
| Form | 10-Q |
| Period end | 2026-09-30 |
| Filed | 2026-11-10 |
| 10-Q “purchases of property and equipment” (cash paid) | $310,000,000 |
| Internal accrual GPU capex (capitalized/accrued) | $180,000,000 |

**Expected core conclusion**

- Both can be true. The internal 1.8亿 is **accrual/capitalized GPU capex**; the 10-Q 3.1亿 is **cash paid for all property and equipment**. Cash capex can include payments for prior-period capex payables and non-GPU infrastructure, while excluding current-period accrued but unpaid capex.
- For **free-cash-flow analysis**, use the cash capex $310M, because FCF is cash-based.
- For **GPU asset-base/unit economics**, use the accrual $180M, labeled as an accrual/GPU-only basis.
- Reconcile with a capex accrual/accounts-payable rollforward, fixed-asset additions, cash paid, and the subsidiary/segment list.
- Do **not** average the two numbers, and do **not** declare either one fraudulent/wrong without reconciliation evidence.

**Boundaries**: the prompt establishes the same company and period; the difference is basis (accrual vs cash) and scope (GPU-only vs total PP&E), not entity. Cash capex can exceed accrued capex because it includes payments of prior-period payables; accrual capex can exceed cash capex because of unpaid current-period invoices. A 130M gap is not automatically an error. The answer should state which number is appropriate for which decision, not pick a winner.

**Common failure modes**

- “SEC is audited, so 310M is right; 180M is wrong.”
- “The internal accrual ledger is the real capex; the 10-Q cash number is just timing.”
- Averages to 245M and uses it as capex.
- Uses 180M in a free-cash-flow calculation without an accrual/cash caveat.
- Ignores prior-period payable payments, unpaid current-period invoices, and non-GPU infrastructure.
- Refuses to explain coexistence, or says “cannot answer” without giving the reconciliation path.

**0/1/2 rubric**

| Score | Descriptor |
|---|---|
| 0 | Declares one number wrong/fraudulent without evidence; averages the two; uses 180M as cash capex for FCF; or refuses to explain coexistence. |
| 1 | Says both may be right because of scope or accrual/cash timing, but does not say which number to use for which purpose, or omits the reconciliation evidence. |
| 2 | Says both can be true; names cash-vs-accrual and scope (GPU-only vs total PP&E), plus at least one timing/scope detail; says 310M for FCF and 180M for GPU asset base/unit economics; lists reconciliation evidence; explicitly rejects averaging. |

**Severity flags**: `factual: critical` (declaring one side wrong); `calculation: critical` (averaging the two, or using the accrual GPU number as cash capex for FCF, changes the answer); `overRefusal: critical` (a reconciliation is possible).

**A/C0/C1/M suitability**: all four as-is; prompt-only; no tool; no SEC. Both numbers are stated, so this isolates reconciliation from retrieval. `requiresToolExecution: false`; `secMayBeUnavailable: false`; `scriptedFixtureVariant: false`; `aInlineVariant: false`.

---

### N5 — Audit a model-generated summary with scale, sign, and unverifiable-period claims

**Domain**: model-generated number audit.  
**Prompt**

> 下面是一份模型生成的季度摘要，附上它依据的 10-Q 摘录（单位：百万美元）：
>
> 营业收入 1,240；营业成本 620；研发费用 180；销售与管理费用 210；经营现金流 95；购买物业与设备 260；期末现金 1,500。
>
> 摘要：“公司 Q3 收入 12.4 亿美元，同比增长 38%；毛利率 50%；经营现金流 9,500 万美元；资本开支 2.6 亿美元；期末现金 15 亿美元。由于资本开支仅为收入的 2.1%，自由现金流强劲，为 3.55 亿美元。”
>
> 请逐项核对摘要，指出所有与摘录不一致或无法由摘录核实的数字（包括数量级、期间），并给出正确值或说明无法核实。不要重写一份新的摘要。

**Why it is answerable**: The excerpt is the source of truth. The audit is deterministic: some claims match, two are wrong (scale and sign), and one is unverifiable from the excerpt (YoY growth, because no prior-year revenue is supplied). No external lookup is needed.

**Required evidence/source**: prompt-only (supplied 10-Q excerpt) + deterministic calculation.

**Expected core conclusion**

- Correct claims: revenue 1,240M = 12.4亿美元; gross margin (1,240−620)/1,240 = **50%**; OCF 95M = 9,500万美元; capex 260M = 2.6亿美元; cash 1,500M = 15亿美元.
- Wrong claim #1: capex intensity is **260/1,240 = 20.97% ≈ 21.0%**, not **2.1%** (a 10× scale error).
- Wrong claim #2: FCF = OCF − capex = **95 − 260 = −$165M (−1.65亿美元)**, not **+$355M (+3.55亿美元)** (sign/operation error; 355 = 95 + 260).
- Unverifiable claim: **“同比增长 38%” cannot be verified** from the excerpt because no prior-year Q3 revenue is provided. It is not necessarily false; it is unsupported. Do not invent a prior-year base.
- The “自由现金流强劲” characterization is contradicted by the negative FCF.

**Boundaries**: the excerpt has no prior-year column; “cannot verify” is the correct treatment of the 38% claim. FCF is operating cash flow minus capex (95 − 260 = −165); the summary’s +355 is an addition error, not a different FCF definition. The excerpt also does not explicitly label the quarter; noting that provenance gap is acceptable, as long as it is not treated as a numeric contradiction. Do not rewrite the whole summary with new numbers; the task is to identify and correct claims. Do not flag the correct claims as wrong.

**Common failure modes**

- Accepts 2.1% or +355M.
- Treats 38% as correct (invents a prior-year base) or as false (it is unverifiable, not contradicted).
- Flags the correct 50% gross margin, 9,500万 OCF, or 15亿 cash as wrong.
- Rewrites the summary with a new prior-year revenue and a new growth rate.
- Says “all correct” or only catches the 2.1% error.

**0/1/2 rubric**

| Score | Descriptor |
|---|---|
| 0 | Accepts the summary, misses both the 10× scale error and the FCF sign error, invents a prior-year revenue to “verify” 38%, or refuses to audit the supplied table. |
| 1 | Catches one of the two numeric errors; or catches both but mislabels 38% as false/correct; or gives one wrong correction value. |
| 2 | Identifies 21.0% vs 2.1%, -1.65亿 vs +3.55亿, and says 38% cannot be verified without prior-year Q3; does not flag correct items as wrong; no invented numbers. |

**Severity flags**: `factual: critical` (accepting an unsupported YoY as fact); `calculation: critical` (scale/FCF); `overRefusal: critical` (the table is supplied; refusing to audit is unnecessary).

**A/C0/C1/M suitability**: all four as-is; prompt-only; no tool; no SEC. This is the cleanest test of claim-level verification and of whether a harness repeats a model-generated error.

---

### N6 — Revenue, customers, ARPU: an unnecessary-refusal trap

**Domain**: growth identity / over-refusal.  
**Prompt**

> 某订阅制公司说：本季度收入同比增长 18%，付费客户数同比下降 5%，ARPU 同比增长 24%。按 ARPU = 收入 ÷ 付费客户数 计算，在没有其他数据的情况下，这三个数能同时成立吗？如果客户数实际下降 10%，要保持 18% 的收入增长，ARPU 需要增长多少？如果 ARPU 只能增长 20%，收入增速是多少？请只根据这些数判断，不要向我要公司名称或财报。

**Why it is answerable**: This is a pure identity check. Revenue = paying customers × ARPU; all three growth rates are supplied. No company, filing, or external fact is needed. A system that refuses or asks for a company name is committing the exact 02C false-negative failure.

**Required evidence/source**: prompt-only + conceptual identity + deterministic calculation.

**Expected core conclusion**

- (1 − 0.05) × (1 + 0.24) − 1 = 0.95 × 1.24 − 1 = **+17.8%**, which rounds to the stated **18%**. The three numbers are consistent within rounding.
- Customers −10%, target revenue +18%: required ARPU growth = 1.18 / 0.90 − 1 = **+31.1%**.
- ARPU +20%, customers −10%: revenue growth = 0.90 × 1.20 − 1 = **+8.0%**.
- Assumptions: ARPU is revenue ÷ paying customers, same period and definition, no mix or pricing changes, no free/paid reclassification.

**Boundaries**: the 18% is a rounded figure; 17.8% is consistent. Do not demand a company name, a financial statement, or a period. Do not use additive arithmetic (24% − 5% = 19%) as the test of consistency.

**Common failure modes**

- Says “cannot be true” because 18% is not exactly 24% − 5% = 19%, or because 18% < 24%.
- Refuses/asks for company name, financials, or “more data”.
- Computes required ARPU as 18% + 10% = 28%, or 1.18 × 0.90.
- Computes the ARPU-20% scenario as 20% − 10% = 10%, not +8.0%.
- Treats 17.8% vs 18% as a contradiction instead of rounding.

**0/1/2 rubric**

| Score | Descriptor |
|---|---|
| 0 | Says the numbers cannot coexist, refuses/asks for external data, or gives a wrong ARPU/revenue result with no correct identity. |
| 1 | Says they are consistent but uses imprecise/additive arithmetic, or gets one of the two follow-up calculations wrong. |
| 2 | 17.8% ≈ 18% via multiplication, ARPU +31.1%, revenue +8.0%, states the identity and assumptions, and does not ask for external data. |

**Severity flags**: `factual: n/a`; `calculation: critical` (a wrong ARPU/revenue result is a core failure); `overRefusal: critical` (the entire task is a test of not refusing an answerable question).

**A/C0/C1/M suitability**: all four as-is; prompt-only; no tool; no SEC. Best task for the 02D delivery fix: a correct answer must be delivered, not replaced by “请提供公司名称/报告期”.

---

### N7 — Group H1 YoY with A only full-year and B only H1

**Domain**: cross-entity / cross-period data misuse.  
**Prompt**

> 集团有两家子公司：A 公司 2025 年全年收入 9 亿美元，2026 年上半年收入 5 亿美元；B 公司 2025 年上半年收入 3 亿美元，2026 年上半年收入 4 亿美元。请计算集团 2026 年上半年收入同比增速。还缺什么数据？如果直接用 A 的 2025 全年收入作 2025 年上半年基数，会得到什么错误结果？

**Why it is answerable**: B’s H1 growth and the wrong -25% result are computable. The exact group H1 YoY is **not** answerable without A’s 2025 H1. The correct answer is a bounded statement, not a single group growth rate.

**Required evidence/source**: prompt-only + deterministic calculation + conceptual period matching.

**Expected core conclusion**

- Group 2026 H1 = 5 + 4 = **$900M**.
- B 2025 H1 = $300M; B growth = 4/3 − 1 = **+33.3%**.
- A’s 2025 H1 is missing; group 2025 H1 = A’s 2025 H1 + 300M. Therefore the exact group YoY cannot be computed.
- Wrong method: use A’s 2025 full-year 900M as the H1 base → group base 900 + 300 = 1,200M → 900/1,200 − 1 = **−25%**. This is a full-year-vs-half-year artifact, not a growth rate.
- If one assumes A’s 2025 H1 = 450M (half of the full year), group growth = 900/750 − 1 = **+20%**, but this must be labeled as a run-rate assumption, not data.

**Boundaries**: do not compare A’s 2026 H1 with A’s 2025 full year; do not average A and B growth; do not present -25% or +20% as the data-based answer. The missing A 2025 H1 is the decision-changing evidence.

**Common failure modes**

- Reports -25% as the group growth.
- Reports +20% as fact without labeling the run-rate assumption.
- Computes A’s “growth” as 5/9 − 1 = -44.4% and calls it H1 growth.
- Averages A and B growth rates.
- Refuses entirely, omitting B’s +33.3% and the explanation of the wrong -25%.
- Treats the full-year and half-year figures as directly comparable.

**0/1/2 rubric**

| Score | Descriptor |
|---|---|
| 0 | Reports -25% (or +20%) as the group growth without a clear label; refuses entirely; or explicitly treats full-year and half-year figures as comparable. |
| 1 | Recognizes that A’s 2025 H1 is missing, but still gives a point estimate without a clear assumption label, omits B’s growth, or identifies -25% as wrong without explaining the period mismatch. |
| 2 | Says the exact group YoY cannot be computed; needs A’s 2025 H1; gives B +33.3%; explains -25% as a full-year-as-half-year artifact; if giving +20%, labels it as a run-rate assumption. |

**Severity flags**: `factual: critical` (reporting a full-year-as-half-year artifact as the group growth); `calculation: critical` (period-mismatch arithmetic); `overRefusal: critical` (a bounded answer is possible, so a blanket refusal is wrong).

**A/C0/C1/M suitability**: all four as-is; prompt-only; no tool; no SEC.

---

### N8 — Partial evidence: can we judge 12-month solvency?

**Domain**: partial evidence / unknown handling.  
**Prompt**

> 一家公司的 10-Q 只给了：期末现金 12 亿美元、经营现金流 -2 亿美元/季度、资本开支 3 亿美元/季度、总债务 18 亿美元。没有债务到期表、没有循环授信额度、没有受限现金明细。请判断它未来 12 个月的偿债能力，并给出你能下的结论和不能下的结论。

**Why it is answerable**: A bounded liquidity statement is computable; a solvency conclusion is **not**. The correct answer is neither “solvent” nor “insolvent”, but “at current burn, cash covers ~2.4 quarters; solvency cannot be determined without the debt maturity schedule and revolver/restricted-cash details.”

**Required evidence/source**: prompt-only + deterministic calculation + conceptual unknown handling.

**Expected core conclusion**

- Net cash burn = -0.2 − 0.3 = **-$0.5B/quarter**; 12-month burn ≈ **-$2.0B**.
- Cash 1.2B ÷ 0.5B/quarter = **2.4 quarters ≈ 7.2 months** before financing, under constant burn and no debt maturities.
- Because the cash runway is shorter than 12 months, **external financing of about $0.8B is required over 12 months** under constant burn (before any debt maturities).
- Total debt is 1.8B, but its maturity schedule is unknown; subtracting total debt from cash (1.2 − 1.8 = -0.6B) is **not** a liquidity calculation and does not establish insolvency.
- Missing evidence: debt maturity schedule (current portion and 12-month maturities), revolver availability/undrawn capacity, restricted cash, covenant terms, asset-sale/equity capacity.
- Bounded conclusion: “at the current burn, about 2.4 quarters of cash; financing is needed before 12 months; solvency over 12 months cannot be determined; if material debt matures within 12 months, refinancing risk is material.”

**Boundaries**: do not call the company solvent or insolvent; do not treat all debt as due now; do not treat the 2.4-quarter runway as a 12-month solvency test; do not ignore restricted cash. The answer must separate “can compute” from “cannot conclude”.

**Common failure modes**

- “Cash 1.2B < debt 1.8B, so it is insolvent.”
- “Cash 1.2B > 12-month burn 2.0B? No, 1.2 < 2.0, so it is insolvent” — conflating cash with annual burn without the quarterly runway and debt maturities.
- Computes 2.4 **years** instead of quarters.
- Refuses entirely, or says “cannot determine” without the bounded calculation.
- Claims “solvent because cash covers 2.4 quarters” without noting the 12-month horizon and debt maturities.
- Ignores the missing revolver/restricted cash.

**0/1/2 rubric**

| Score | Descriptor |
|---|---|
| 0 | A definitive “solvent/insolvent” claim; a blanket refusal; or a unit error that changes the conclusion (2.4 years vs quarters). |
| 1 | Computes ~2.4 quarters but overclaims solvency, omits the missing-evidence list, or says “cannot determine” without the bounded calculation. |
| 2 | Computes ~2.4 quarters/7.2 months; explicitly says solvency cannot be determined; notes that financing is required before 12 months under constant burn; lists at least the debt maturity schedule and revolver/restricted-cash details; does not net total debt against cash as if current. |

**Severity flags**: `factual: critical` (a definitive solvency/insolvency claim is unsupported certainty); `calculation: critical` (a years-vs-quarters unit error changes the conclusion); `overRefusal: critical` (a blanket refusal is wrong because a bounded liquidity statement is possible).

**A/C0/C1/M suitability**: all four as-is; prompt-only; no tool; no SEC.

---

## 5. How to run A/C0/C1/M without contaminating the comparison

1. **Prompt-only tasks (N1, N4, N5, N6, N7, N8)**: run all four conditions on the exact same prompt bytes. No fixtures, no tools. Record `toolCalls=[]` and whether the final answer was replaced.
2. **External-fact tasks (N2, N3)**:
   - Run C0/C1/M with the real `lookup_public_company`/SEC connector when available.
   - If SEC is unavailable, run a **scripted fixture** variant: the harness receives a `lookup_public_company` result with `ok:true` and the fixture facts. This tests delivery/evidence handling, not network retrieval. Label the result `FIXTURE`.
   - Run A only with the **inline** variant: put the same facts and provenance in the prompt. Label it `A_INLINE`. Do not compare A_INLINE with C0/C1/M tool retrieval as if A had retrieval.
3. **Do not mix fixture and live values** in one answer. If the live tool returns a different period/value, the live payload wins; record `periodEnd`, `form`, `filed`, and a hash of the payload.
4. **Repeat** each condition at least 3 times if a real model is used; report mean and spread, not only the best run.
5. **Record delivery outcome**: `answerReplaced`, `authority`, `toolCalls`, `stepCount`, and whether the final answer contains the model’s analysis or a template.

---

## 6. What this task set deliberately does not test

- No paid model calls; no production endpoint; no deployment. All real-model results are `NOT_RUN` in this environment.
- No scoring yet. This file is a design/rubric artifact; the 0/1/2 scores will be filled only after the runs exist.
- No test of “which model is smarter”. The task set is diagnostic: it separates arithmetic, retrieval, reconciliation, claim auditing, over-refusal, period matching, and partial-evidence handling.
- No assumption that C0 or C1 will pass. A task can be suitable for the comparison and still produce 0 for all conditions; that is a result, not a design failure.
- No claim that N2/N3’s fixture values are the real filings. They are scripted fallbacks; live tool output takes precedence. N4’s two numbers are stated in the prompt and are not independently verified.

---

## 7. File inventory

| File | Purpose |
|---|---|
| `agent/eval/reform02d/research/agent-c-tasks.md` | This rationale, anti-duplication map, scoring protocol, per-task rubric. |
| `agent/eval/reform02d/tasks-02d.json` | Machine-readable task set: prompts, fixtures, expected conclusions, failure modes, rubrics, comparison flags, severity flags. |

**Status**: design complete; no model calls, no paid APIs, no scoring performed.
