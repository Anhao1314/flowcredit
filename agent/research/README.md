# Versioned research inputs

This directory holds tracked research inputs, not private user studies or session storage. Execution code is in [src/research](../src/research); the runtime history store is separate.

| File | Role |
| --- | --- |
| [credit-events.json](credit-events.json) | Credit-event records used by research; distinguish strict and broad event semantics |
| [credit-events.example.json](credit-events.example.json) | Example fixture, not an additional event source |
| [governance-events.json](governance-events.json) | Separate governance overlay, not credit labels |
| [predictions.json](predictions.json) | Recorded research predictions for subsequent evaluation |
| [intent-eval-set.json](intent-eval-set.json) | Intent classification evaluation cases |

Preserve provenance, version and historical failures. Never promote machine-proposed event labels without review, mix proxy labels with strict credit events, or turn missing observations into zero. A historical result is not a calibrated probability. See the [model card](../../docs/model-card.md) and [workflows](../../docs/workflows.md).
