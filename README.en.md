<div align="center">

# FlowCredit

### Make AI Economics Verifiable.

**AI-native Economic Research Agent**

From tokens and compute to revenue, costs, profit and cash flow.<br>
Evidence first. Deterministic calculation. Bounded intelligence.

[![CI](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-64748b)](LICENSE)
[![Finch r2](https://img.shields.io/badge/Finch_r2-In_review-64748b)](#release-status)

[简体中文](README.md) · [Quick start](#quick-start) · [Research](#research) · [Docs](docs/README.md)

</div>

---

## 01 · Research the economics of AI

An AI company can consume more tokens and deploy more GPUs without generating more profit or available cash. FlowCredit studies these economic relationships rather than simply retrieving statements, generating risk scores or predicting stock prices.

```mermaid
flowchart LR
    A["Token / Usage"] --> B["Compute"]
    B --> C["Revenue & Cost"]
    C --> D["Profit"]
    D --> E["Cash Flow"]
    E --> F["Economic Value"]
```

This is a research lens, not an identified causal model. Whether growth creates value depends on scope, billing units, contracts, cost structure and collections evidence.

| Research area | Example question |
| --- | --- |
| **AI unit economics** | How do API prices, GPU rentals, throughput and utilization affect break-even? |
| **Operating performance** | Is revenue growth driven by usage, price or customer mix? |
| **Capital and cash flow** | How do capex, leases and working capital affect cash pressure? |
| **Risk and evidence** | What can be recomputed, what is interpretation, and what lacks evidence? |

## 02 · Intelligence with boundaries

The model coordinates research rather than acting as the sole authority for financial facts or calculations.

| Layer | Responsibility |
| --- | --- |
| 🧠 **Intelligence** | With explicit consent, organize questions, select tools and explain results |
| 🔧 **Runtime** | Bounded tool loops, routing, fixed workflows and failure handling |
| 🧮 **Calculation** | Deterministic expressions, operating ledgers and versioned risk rules |
| 📚 **Evidence** | Separate disclosures, submitted records, interpretations, gaps and conflicts |
| 🛡️ **Governance** | Authentication, preflight, durable reservations and capacity admission in the release candidate |

```mermaid
flowchart TD
    Q["Research question"] --> R["Agent / Research API / Workflows"]
    R --> T["Domain tools"]
    T --> E["Evidence & deterministic calculation"]
    E --> O["Answer / limits / next evidence"]
    G["Consent · auth · budget · deadlines"] -.-> R
```

This is a cross-version conceptual map, not a claim that every entry shares one free-planning loop. Correct arithmetic cannot guarantee correct formulas, metrics or periods.

<a id="research"></a>
## 03 · Research, not just a demo

Research materials, experiment code, negative results and reviews are retained. Discovery links are pinned to the release candidate.

| Experiment | Focus | Read |
| --- | --- | --- |
| D01 · Economic foundations | CoreWeave operating research, factual recomputation and agent efficiency | [Report](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery01/REPORT.md) |
| D02 · Value transmission | Capital investment, cash gaps, comparability and counterexamples | [Report](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery02/REPORT.md) |
| D03 · Economic cognition | Knowledge injection, formula selection and AI unit economics | [Report](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery03/REPORT.md) |

**A reproducible conditional experiment.** D03 assumes $0.60 per million output tokens and uses public H100 rental rates to estimate break-even throughput of roughly 1,287–3,736 tokens/s. This is scenario arithmetic, not a provider's actual internal cost. [Calculation materials](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery03/case/README.md)

D03's eight-question formula-selection experiment found small score improvements with knowledge, higher token costs and persistent formula errors. Incremental agent research value remains unestablished.

<a id="release-status"></a>
## 04 · Release status

> **Finch r2 · In review** (maintainer release record · 2026-12-11)
>
> Production deployment, real Finch Direct connection tests and r2 review submission have been reported completed. Public availability has not been confirmed.

| Code line | Status and purpose |
| --- | --- |
| [main](https://github.com/Anhao1314/flowcredit/tree/main) | Default development baseline; local quick start targets this branch |
| [release/finch-20261211](https://github.com/Anhao1314/flowcredit/tree/a5343940b80b4a7d909bf4423635055abb4f0979) | Frozen production candidate · [`a534394`](https://github.com/Anhao1314/flowcredit/commit/a5343940b80b4a7d909bf4423635055abb4f0979) |

The candidate has reported 491/491 offline agent regression tests passing, alongside real platform health, preflight, invocation and contract checks. Buyer-visible answer quality, paid-user outcomes and failure compensation remain unverified.

[Finch Composer contract](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/docs/finch/COMPOSER-CONTRACT.md) · [Input schema](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/contracts/finch-chat-input.schema.json) · [Output schema](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/contracts/finch-chat-output.schema.json) · [Marketplace (may be unavailable during review)](https://www.finchtech.ai/zh-Hans/market/chips/agent-e96e9a01-50aa-4686-bd0e-1aa9cdfcf967)

The Finch preview is single-turn and text-only, with explicit consent for model processing. Its restricted production HTTP surface differs from local development. Capacity is limited. Do not submit sensitive data.

<a id="quick-start"></a>
## 05 · Start locally

Requires Node.js **22.19+ in the 22 series, or 24+**.

```bash
git clone https://github.com/Anhao1314/flowcredit.git
cd flowcredit/agent
npm ci
npm start
```

Open the [local research interface](http://127.0.0.1:8787/chat). From a second terminal in `agent/`:

```bash
curl http://127.0.0.1:8787/api/v1/research \
  -H 'Content-Type: application/json' \
  --data-binary @contracts/finch-research-test-input.json
```

The local deterministic path requires no model key; external evidence retrieval may need network access. This example does not target Finch-only production. Public deployments require separate authentication and resource controls.

```bash
npm run check
npm run validate:public-api
npm run validate:finch-contract
npm run test:quant
npm run eval:research -- --out /tmp/flowcredit-research-acceptance.json
```

## 06 · Repository map

| Area | Entry |
| --- | --- |
| Agent domain and runtime | [agent/src](agent/src/README.md) · [agent/core](agent/core/README.md) |
| Interaction and API | [agent/console](agent/console/README.md) · [agent/contracts](agent/contracts/README.md) |
| Research and validation | [agent/research](agent/research/README.md) · [agent/eval](agent/eval/README.md) · [agent/test](agent/test/README.md) |
| Independent quant experiments | [quant](quant/README.md) |
| Engineering and release | [deploy](deploy/README.md) · [docs](docs/README.md) · [CHANGELOG](CHANGELOG.md) |

Independent Quant, legacy credit scores and historical releases are retained for research provenance, not as promises of Finch r2 capabilities.

---

**Research principle** · Let evidence determine judgments, and new evidence change them.

Missing is not zero. Correct arithmetic is not correct formula selection. Passing tests is not proof of commercial value. FlowCredit provides no statutory audit opinions, investment advice, automated lending decisions, default probabilities or guaranteed financial conclusions.

<div align="center">

[MIT License](LICENSE) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

</div>
