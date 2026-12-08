# Regression tests

From `agent/`, `npm test` discovers `test/*.test.js` using Node's test runner. Keep this flat test layout until the test command and CI are explicitly migrated.

| Focus | Representative suites |
| --- | --- |
| Operating research | [business-research](business-research.test.js), [research-history](research-history.test.js), [revenue-bridge](revenue-bridge.test.js), [collection-bridge](collection-bridge.test.js), [capacity-bridge](capacity-bridge.test.js) |
| Agent governance | [agent-core](agent-core.test.js), [agent-governance-core](agent-governance-core.test.js), [risk-assistant](risk-assistant.test.js), [llm-layering](llm-layering.test.js) |
| API / Finch / workflow | [public-api](public-api.test.js), [finch-research](finch-research.test.js), [finch-contract](finch-contract.test.js), [workflows-api](workflows-api.test.js), [security](security.test.js) |
| Historical research | [research-panel](research-panel.test.js), [research-replay](research-replay.test.js), [calibration](calibration.test.js), [predictions](predictions.test.js), [credit-events](credit-events.test.js) |
| Risk assessment | [risk-core-v021](risk-core-v021.test.js), [capital-structure](capital-structure.test.js), [intake-v03](intake-v03.test.js), [evidence-pack](evidence-pack.test.js) |

This is a navigation map, not a complete coverage claim. Test fixtures and offline scripted outputs do not establish live-model performance or real-user value. See [evaluation](../eval/README.md) and [CI](../../.github/workflows/ci.yml). Quant tests live separately under [quant/test](../../quant/test).
