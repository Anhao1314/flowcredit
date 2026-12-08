# Agent source map

[Agent runtime](../README.md) · [Repository documentation](../../docs/README.md)

| Domain | Main files |
| --- | --- |
| HTTP transport / routing | [server.js](server.js), [chat-pipeline.js](chat-pipeline.js), [security.js](security.js), [idempotency-store.js](idempotency-store.js) |
| Operating research | [business-research.js](business-research.js), [research-history.js](research-history.js), [cash-hypotheses.js](cash-hypotheses.js), [operating-hypotheses.js](operating-hypotheses.js) |
| Operating ledgers | [revenue-bridge.js](revenue-bridge.js), [collection-bridge.js](collection-bridge.js), [capacity-bridge.js](capacity-bridge.js) |
| Credit assessment | [risk-core-v021.js](risk-core-v021.js), [rules-v021.js](rules-v021.js), [assessment-service.js](assessment-service.js), [risk-tools.js](risk-tools.js) |
| Intake and evidence | [intake-v03.js](intake-v03.js), [nl-draft-v01.js](nl-draft-v01.js), [evidence-status.js](evidence-status.js), [connectors](connectors/README.md) |
| Agent | [harness/risk-agent.js](harness/risk-agent.js), [llm](llm), [risk-intents.js](risk-intents.js), [risk-assistant.js](risk-assistant.js) (compatibility facade) |
| Finch adapters | [finch-chat.js](finch-chat.js), [finch-intents.js](finch-intents.js), [finch-contract.js](finch-contract.js), [finch-research-contract.js](finch-research-contract.js) |
| Fixed workflows | [workflows/index.js](workflows/index.js), [workflow documentation](../../docs/workflows.md) |
| Historical research | [research](research), [versioned inputs](../research/README.md) |
| Knowledge | [knowledge/compute-graph.js](knowledge/compute-graph.js), [graph data](../knowledge/compute-graph.json) |

These are logical ownership groups, not a new dependency graph or a claim that all paths share one runtime. The actual imports and contracts govern. Keep compatibility facades and versioned rule files until a separately verified migration proves they are unnecessary. Infrastructure belongs in [core](../core/README.md); Quant remains separate.
