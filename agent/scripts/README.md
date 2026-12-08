# Maintenance and research scripts

Run commands from `agent/` unless specified otherwise. This is an inventory, not an instruction to execute everything.

| Category | Files / commands |
| --- | --- |
| Engineering checks | [check-syntax.js](check-syntax.js), [check-quant-isolation.js](check-quant-isolation.js), `npm run check` |
| API verification | [validate-assess-api.js](validate-assess-api.js), [validate-public-api.js](validate-public-api.js), [validate-finch-contract.js](validate-finch-contract.js) |
| Release verification | [verify-release.js](verify-release.js), [verify-finch-submission.js](verify-finch-submission.js), [external-alpha-smoke.js](external-alpha-smoke.js) |
| Offline intent evaluation | [intent-eval-once.mjs](intent-eval-once.mjs) |
| Live public-data diagnostics | [event-scan-once.mjs](event-scan-once.mjs), [event-verify-once.mjs](event-verify-once.mjs), [gap-diagnose-once.mjs](gap-diagnose-once.mjs), [diagnose-coverage-ic.mjs](diagnose-coverage-ic.mjs) |
| Live model experiment | [risk-agent-prompt-probe.mjs](risk-agent-prompt-probe.mjs); explicit authorization and cost accounting required |
| Local credential configuration | [set-key.js](set-key.js); operator-only, writes private local configuration, not a validation step |

Do not run live diagnostics as offline tests or modify credentials during repository cleanup. Release verification runs multiple subordinate checks; see [CI](../../.github/workflows/ci.yml) and [package scripts](../package.json). Keep historical diagnostic scripts at stable paths until imports and operational references have been reviewed.
