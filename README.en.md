<div align="center">

# FlowCredit

**AI-native Economic Research Agent**

### Make AI Economics Verifiable.

Understand how AI economic activity translates into revenue, cost, cash flow and risk.

[简体中文](README.md) · [Quick start](#quick-start) · [Documentation](docs/README.md) · [Finch integration](docs/finch/RESEARCH-CONTRACT.md)

</div>

---

## 🎯 Why FlowCredit?

AI companies consume tokens, acquire GPUs, sign compute contracts and generate revenue. Does growth in compute activity create sustainable economic value? Does revenue turn into cash? Does expansion improve operations or increase future payment pressure?

FlowCredit starts with an operating question and connects public disclosures, submitted operating records, deterministic calculations and research hypotheses. The goal is not an impressive score, but judgments that can be inspected, challenged and revised with new evidence.

Designed for researchers and analysts studying AI inference providers, GPU clouds and compute operators, and teams reconciling operating records. Research / External Alpha software, not an automated investment or credit-decision system.

## 🧠 Capabilities

| Capability | Research question | Entry |
| --- | --- | --- |
| **Operating research** | Revenue changes, collections, compute commitments and cash pressure | [Research API](docs/finch/RESEARCH-CONTRACT.md) |
| **Public-company research** | Financials, capital structure, commitments, governance and evidence gaps | [Workflows](docs/workflows.md) |
| **Credit-risk assessment** | TAI, CCI, grades and missing inputs from operating records | [Model card](docs/model-card.md) |
| **Historical quantitative research** | Point-in-time panels, factor diagnostics, Merton DD, replay and calibration | [Workflows](docs/workflows.md) |
| **Prediction and evidence review** | Evaluate existing predictions; retain failures and unverifiable outcomes | [Prediction referee](docs/workflows.md) |
| **Independent quant experiments** | Signals, risk guards, cost-aware backtests and strategy adjudication | [Quant](quant/README.md) |

Public disclosures cannot replace private token, GPU, customer and collections ledgers. Missing data is not zero.

### Three operating ledgers

| Link | Calculation |
| --- | --- |
| Usage → revenue | Matched customer and billing-unit quantities and net unit prices; composition changes |
| Invoices → collections | Fixed invoice cohort, due dates and receipts through the cutoff |
| Compute commitments → operating pressure | Capacity, fixed commitments, prices, variable costs and payment dates |

Operating ledger money uses **integer USD cents**. Reports distinguish public disclosures, submitted records, possible explanations and missing evidence.

## ⚙️ How it works

```text
Question / conversation / structured data
                 |
           Request routing
                 |
        +--------+--------+
        |                 |
   Research API     Agent / workflows
        |                 |
        +--- Domain tools / calculations ---+
                         |
      Sources, metrics, hypotheses, evidence gaps
                         |
        Explanation / review / follow-up research
```

- **Model**: with consent, selects tools, organizes explanations or selects the next evidence request; never owns authoritative scores.
- **Runtime**: bounded tool loops, sessions, deadlines, fallback and fixed workflows.
- **Evidence**: separates disclosures from submitted records and preserves unknowns.
- **Authority**: operating ledger numbers, TAI, CCI and grades are produced by deterministic code. Quant operates independently; models cannot promote research rules themselves.

This is a conceptual map. The independent operating research API and agent/workflow routes are not one shared free-planning loop in this revision.

<a id="quick-start"></a>
## 🚀 Quick start

Requires Node.js **22.19+ in the 22 series, or 24+**.

```bash
git clone https://github.com/Anhao1314/flowcredit.git
cd flowcredit/agent
npm ci
npm start
```

Open the [local chat page](http://127.0.0.1:8787/chat). In a second terminal, from the same `agent/` directory:

```bash
curl http://127.0.0.1:8787/api/v1/research \
  -H 'Content-Type: application/json' \
  --data-binary @contracts/finch-research-test-input.json
```

The local deterministic path does not require a model key; public-data retrieval may still require network access. Public deployments require Bearer authentication and should not expose the local service directly.

| Entry | Purpose |
| --- | --- |
| `/chat` | Browser research interface |
| `POST /api/v1/research` | Operating questions and ledger research |
| `POST /api/v1/agent/ask` | Bounded agent interaction |
| `GET /api/v1/workflows` | Discover six fixed workflows |
| `POST /api/v1/assess` | Structured credit assessment |

Track a study with a private random UUID `researchId` and the preceding revision. Set `FC_RESEARCH_HISTORY_DIR` for restart recovery. Storage supports one writer and up to 20 snapshots per study. See the [API](docs/public-api-v1.md).

## 🔬 Experiments and evidence

Synthetic example: reveal only evidence available in June, reveal July receipts, then replay the original June inputs.

| Check | End of June | End of July |
| --- | ---: | ---: |
| Overdue outstanding | USD 400 | USD 0 |
| Unmatured outstanding | USD 900 | USD 0 |
| GPU prepayment explains cash pressure | Unresolved | Unresolved |

Seven checks passed in the recorded experiment, including stable replay. Data is `SYNTHETIC`; real-user evaluation is `REAL_USER_NOT_RUN`.

```bash
# From agent/; offline evaluation is not live-model evaluation
npm test
npm run test:quant
npm run test:finch-research
npm run eval:agent
npm run eval:research -- --out /tmp/flowcredit-research-acceptance.json
```

| Validation | Evidence and limitations |
| --- | --- |
| Engineering | [CI](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml) records regression, contract and offline checks |
| Agent | [Evaluation guide](agent/eval/README.md): deterministic and scripted tests, not live-model quality |
| Credit prediction | [Model card](docs/model-card.md): sparse events, survivorship bias and unestablished calibration |
| User benefit | Analyst comparisons, time savings and judgment improvement remain unmeasured |

## 🔌 Finch and API

Operating research has a dedicated contract: `POST /api/v1/research`, returning `data.answer` and structured fields. Discover schemas via `GET /api/v1/research/schema`. Supports privately configured Bearer credentials, idempotent retries and saved-study queries.

[Integration guide](docs/finch/RESEARCH-CONTRACT.md) · [Input schema](agent/contracts/finch-research-input.schema.json) · [Output schema](agent/contracts/finch-research-output.schema.json) · [Synthetic response](agent/contracts/finch-research-test-output.example.json)

Source-level research contract tests exist. New deployment, Finch listing activation and real platform invocation are not demonstrated by this repository baseline; keep the existing credit-risk contract separate.

## 📂 Repository

| Path | Responsibility |
| --- | --- |
| [agent/src/](agent/src) | Operating research, risk engine, connectors, agent and workflows |
| [agent/core/](agent/core/README.md) | Model gateway, tool registry, sessions, run records and checkpoints |
| [agent/console/](agent/console) | Chat and research interface |
| [agent/contracts/](agent/contracts/README.md) | API schemas and examples |
| [agent/eval/](agent/eval/README.md) · [agent/test/](agent/test) | Offline evaluation, acceptance and regression |
| [quant/](quant/README.md) | Independent deterministic quant research |
| [docs/](docs/README.md) | Technical guides, Finch, research boundaries, deployment and history |

## 🧭 Research principles

**Let evidence determine judgments, and new evidence change them.** Passing engineering tests is not proof of predictive validity. Submitted records are not independent verification. A risk grade is not a default probability.

FlowCredit provides no statutory audit opinion, automatic lending approval, default probability, expected loss or automated trading. Research conclusions are not investment advice.

---

<div align="center">

**Make AI Economics Verifiable.**

[MIT License](LICENSE) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

</div>
