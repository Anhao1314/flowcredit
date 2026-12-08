# Browser console

| File | Role |
| --- | --- |
| [chat-build.js](chat-build.js) | Source generator for the main chat HTML |
| [chat.html](chat.html) | Generated, tracked chat page served by the agent |
| [finch-chat.html](finch-chat.html) | Separate Finch-compatible chat page and deployment site asset |

To rebuild the main page, from `agent/` run `node console/chat-build.js`. The broader `npm run console` also builds the independent Quant console. Review generated diffs and test the affected page; do not edit generated main HTML without keeping its source generator consistent.

Both HTML entry points are referenced by deployment Dockerfiles; retain them unless an explicit migration updates the runtime and deployment configuration. Browser presentation does not change authoritative financial fields.
