<p align="center">
  <img src=".github/assets/flowcredit.svg" width="100%" alt="FlowCredit · Synthetic billable revenue rose from USD 10 to 18, with 5 from volume and 3 from price." />
</p>

<p align="center">
  <strong>An AI economics research agent for tracing compute usage to revenue, costs and cash collections</strong>
</p>

<p align="center">
  <a href="README.md">中文</a> · <a href="#quick-start">Quick start</a> · <a href="#research">Research</a> · <a href="docs/README.md">Docs</a> · <a href="#release-status">Finch</a>
</p>

## Revenue grew 80%. How much cash came in?

A fictional inference provider sold 10 GPU-hours at USD 1 each in August. In September it sold 15 at USD 1.20 each. Billable revenue rose **from USD 10 to USD 18**. How much of that increase reached the bank?

FlowCredit separates the question into three calculations.

| Question | Calculation | Finding |
| --- | --- | --- |
| What drove growth? | 5 additional hours at USD 1, plus a USD 0.20 increase across 15 hours | **USD 5** from volume and **USD 3** from price |
| What was collected? | By September 30, the submitted invoice had USD 10 due and USD 4 paid | **40%** collected on that invoice, **USD 6** overdue |
| Does contracted demand cover capacity costs? | Each hour contributes USD 1 toward a USD 50 commitment. Customers signed for 35 hours. | **15 more hours** needed to break even |

**Does the collection rate apply to all revenue?** The sample does not map the full USD 18 to invoices and payments. FlowCredit returns `partial-analysis`. The next step is to match billing lines to invoices, due dates and payment allocations.

[Sample input](agent/contracts/finch-research-test-input.json) · [Full response](agent/contracts/finch-research-test-output.example.json) · [Response schema](agent/contracts/finch-research-output.schema.json)

<a id="quick-start"></a>

## Reproduce the case locally

Use Node.js 22.19+ on the 22.x line or Node.js 24+. The fixture sets `modelConsent: false` and needs no model key.

```bash
git clone https://github.com/Anhao1314/flowcredit.git
cd flowcredit/agent
npm ci
npm start
```

Open the [research console](http://127.0.0.1:8787/chat). To reproduce the numbers above, open a second terminal in `flowcredit/agent/` and submit the fixture.

```bash
curl http://127.0.0.1:8787/api/v1/research \
  -H 'Content-Type: application/json' \
  --data-binary @contracts/finch-research-test-input.json
```

Read `data.status` and `data.answer`, inspect `data.operatingLedgers` for the arithmetic, then check `data.nextEvidence` for missing records. This request targets the local development server.

<details>
<summary>Developer checks</summary>

```bash
npm run check
npm run validate:public-api
npm run validate:finch-contract
npm run test:quant
npm run eval:research -- --out "$(mktemp -d)/acceptance.json"
```

</details>

## How a finding takes shape

1. **Check scope.** [Evidence connectors](agent/src/connectors/) distinguish public disclosures from submitted records. Match the entity, period and units. Missing values remain unknown.
2. **Recompute the ledgers.** The [research API](agent/contracts/README.md) returns calculations, hypotheses and evidence gaps. Review the formula and denominator separately from the arithmetic.
3. **Test alternatives.** Compare invoices still within terms with overdue balances before attributing a cash gap to late payment. Model assistance requires explicit consent. Versioned rules retain decision authority.

<a id="research"></a>

## Research notebook

| Study | Research question |
| --- | --- |
| [01 · CoreWeave](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery01/REPORT.md) | Which operating metrics can be recomputed from disclosures? |
| [02 · Capital and cash flow](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery02/REPORT.md) | Where can cross-company comparisons double-count capital or cash needs? |
| [03 · Inference economics](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery03/REPORT.md) | Does economic context help the model select the right formula? |

In the [D03 scenario](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery03/case/README.md), at USD 0.60 per million output tokens and USD 4.39 per GPU-hour, rent alone requires an average of **2,032 output tokens per second**. Other costs are excluded. Actual provider margins remain unknown.

On eight D03 questions, additional context slightly improved formula selection while raising costs. Errors persisted. The study leaves the incremental value of agent assistance open.

<a id="release-status"></a>

## Finch and versions

The commands above target `main`. The [Finch r2 candidate](https://github.com/Anhao1314/flowcredit/tree/a5343940b80b4a7d909bf4423635055abb4f0979) uses a separate single-turn text interface. The [December 11, 2026 record](docs/README.md) documents submission for review. Current marketplace availability is unverified. Keep sensitive records out of requests.

[Composer contract](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/docs/finch/COMPOSER-CONTRACT.md) · [Input](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/contracts/finch-chat-input.schema.json) · [Output](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/contracts/finch-chat-output.schema.json) · [Finch](https://www.finchtech.ai/zh-Hans/market/chips/agent-e96e9a01-50aa-4686-bd0e-1aa9cdfcf967)

## Explore the repository

- **Agent** · [Domain](agent/src/README.md) · [Core](agent/core/README.md) · [Console](agent/console/README.md) · [API](agent/contracts/README.md)
- **Research** · [Data](agent/research/README.md) · [Evaluation](agent/eval/README.md) · [Tests](agent/test/README.md) · [Quant](quant/README.md)
- **Engineering** · [Deployment](deploy/README.md) · [CI](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT](LICENSE)

> FlowCredit supports research and review. Quant experiments are separate from the Finch service. The project provides no investment advice, statutory audit opinions, automated credit approvals or default probabilities.
