<div align="center">

# FlowCredit

### Understand the business behind AI compute

**Make AI Economics Verifiable.**

Start with an operating question. Connect compute, revenue and collections through reproducible calculations and judgments that can change with new evidence.

[简体中文](README.md) · [Quick start](#quick-start) · [Finch integration](docs/finch/RESEARCH-CONTRACT.md) · [API](docs/public-api-v1.md)

[![CI](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml/badge.svg)](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

</div>

---

## Revenue grew. Why is cash tighter?

New invoices may still be within their payment terms. Existing customers may be overdue. A GPU contract may require cash before the associated revenue arrives.

FlowCredit investigates operating questions like these. It retrieves public disclosures for a reporting period, accepts operating ledgers, calculates changes, evaluates possible explanations and requests the next useful piece of evidence. Analysts can return with the next period’s records and compare the earlier judgment with what happened.

Designed for analysts studying inference providers, GPU clouds and compute operators, and for teams preparing operating records or reconciling billing and collections.

## Three operating ledgers

| Link | Question | Inputs |
| --- | --- | --- |
| **Usage → revenue** | Did growth come from volume, price, or customer and billing-unit entry and exit? | Matched quantities and net unit prices across two periods |
| **Invoices → collections** | What was collected, what is overdue, and what has yet to mature? | A fixed invoice cohort, due dates and receipts through the cutoff |
| **Compute commitments → operating pressure** | Can signed demand cover the commitment? What utilization breaks even? | Capacity, fixed commitments, prices, variable costs and payment dates |

Money is calculated in **integer USD cents**. With consent, a model can select the next evidence request. Ledger calculations and hypothesis statuses come from deterministic code.

## What a study delivers

- A current assessment with public facts and submitted records identified.
- Competing explanations marked supported, weakened or unresolved.
- One next evidence request to help distinguish the remaining explanations.
- Saved judgments and period-by-period comparisons, including later receipts against the same invoices.

### A reproducible synthetic case

The acceptance runner seals the June response, reveals July collections, and replays the original June inputs.

| Check | End of June | End of July |
| --- | --- | --- |
| Overdue outstanding on submitted invoices | USD 400 | USD 0 |
| Unmatured outstanding | USD 900 | USD 0 |
| Outcome of the original two invoices | Partially paid or not yet due | Both fully paid |
| GPU prepayment as a cause of cash pressure | Unresolved | Unresolved |

All **7 checks pass**, including identical replay of the earlier inputs. The report labels the data `SYNTHETIC` and the real-user evaluation `REAL_USER_NOT_RUN`.

## Quick start

Requires Node.js **22.19+ within the 22 series, or 24+**.

```bash
git clone https://github.com/Anhao1314/flowcredit.git
cd flowcredit/agent
npm ci
npm start
```

Open [the local research page](http://127.0.0.1:8787/chat). Enter a company, reporting-period end and operating question. The form also accepts ledger JSON. A runnable [research request](agent/contracts/finch-research-test-input.json) is included.

```bash
curl http://127.0.0.1:8787/api/v1/research \
  -H 'Content-Type: application/json' \
  --data-binary @contracts/finch-research-test-input.json
```

Deterministic local research runs without a model key. Public deployments require Bearer authentication. When a public data source is unavailable, the report retains the evidence gap.

## Follow the same question across periods

Use a private random UUID as `researchId` and submit the same company and question with a new reporting date and the last returned revision.

Configure `FC_RESEARCH_HISTORY_DIR` to preserve snapshots across service restarts. The page provides controls to load the previous study or start a new one. Each revision preserves the judgment, explanations and pending evidence. Storage currently supports **one writer process**, with up to 20 snapshots per study.

Submit complete ledgers for each period. Later invoice receipts are compared only when the invoice identity, customer, dates and face value agree. Revision conflicts, timeouts and oversized responses are checked before saving.

[API and continuation contract](docs/public-api-v1.md)

## Finch integration

The operating research endpoint has dedicated input and output schemas.

| Setting | Value |
| --- | --- |
| Invocation | `POST /api/v1/research` |
| Result | `data.answer` plus structured research fields |
| Authentication | Privately configured Bearer credential |
| Schema discovery | `GET /api/v1/research/schema` |
| Saved history | `GET /api/v1/research/{researchId}` |
| Retries | `Idempotency-Key` replays the same logical result |

[Integration guide](docs/finch/RESEARCH-CONTRACT.md) · [Input schema](agent/contracts/finch-research-input.schema.json) · [Output schema](agent/contracts/finch-research-output.schema.json) · [Example response](agent/contracts/finch-research-test-output.example.json)

**Source-level integration is tested. Deployment, Finch listing activation and a real platform invocation remain pending.** Hosted browser access also requires an authenticated gateway.

## Validation and boundaries

| Area | Evidence |
| --- | --- |
| Engineering regression | 333 Agent tests and 164 quant tests passed when the research changes merged |
| Finch research contract | 6 focused tests covering auth, schemas, tracked revisions and idempotency |
| Continuous research | 7 synthetic evidence-reveal and replay checks |
| Real-user benefit | Analyst comparison, time saved and judgment improvement remain unmeasured |
| Risk scoring | Expert rules and sparse historical labels; predictive validity remains unestablished |

Submitted records still need their authenticity, coverage and entity scope checked. Group financial disclosures may not explain a particular inference business. Historical availability dates, event coverage and model limitations are documented in the [model card](docs/model-card.md).

```bash
npm test
npm run test:quant
npm run test:finch-research
npm run eval:research -- --out /tmp/flowcredit-research-acceptance.json
```

## Repository

| Path | Contents |
| --- | --- |
| [agent/src](agent/src) | Operating research, ledgers, saved studies and credit-risk assessment |
| [agent/console](agent/console) | Research and credit-assessment interface |
| [agent/contracts](agent/contracts) | Machine-readable contracts and synthetic fixtures |
| [agent/eval](agent/eval) | Offline evaluation and evidence-reveal acceptance |
| [agent/core](agent/core) | Tool registry, model gateway, sessions and checkpoints |
| [quant](quant/README.md) | Independent deterministic quant research |
| [docs](docs) | API, Finch, model boundaries and deployment guides |

Existing credit-risk APIs provide TAI, CCI, grades and evidence gaps. Quant retains its own signal, cost-aware backtesting and strategy-adjudication workflow.

FlowCredit began in digital finance and Web3, and continues to investigate how AI operating activity translates into economic value.

[MIT License](LICENSE)
