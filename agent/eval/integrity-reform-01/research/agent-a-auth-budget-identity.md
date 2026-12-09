# Integrity Reform 01 — 子代理 A：授权门禁 / 预算 / 身份与状态

基线：`/Users/yimingyang/.zcode/workspace/flowcredit-quant`（只读源码，未改代码、未提交）。
方法：静态阅读 + 在 `/tmp/fc-integrity-a` 用真实模块构造替身 transport/router 复现；未触网。

## 结论表

| 问题 | 状态 | 代码行 | 证据 | 缺口 |
|---|---|---|---|---|
| **P0-01** `modelConsent=false` 仍可调用模型 | **REPRODUCED** | `agent/src/harness/risk-agent.js:413-414`（豁免名单）、`:557-577`（`finish`）、`:563-566`（routerRescue）、`:479-498`（`deterministicResult` router 分支）、`:428-430`（`budgetViolation` 通过后 `model.chat`）；`askRiskStream` 同一缺陷 `:771-773` | 脚本化 `deterministicRouter` 返回 `authority:"deterministic-router"`（无 `assessmentFingerprint`）的答案 `"CoreWeave 2026Q3 收入约 12.3 亿美元，环比增长 18%"`，payload 只含 `revenueUsd=1180000000`。`askRisk({modelConsent:false})` 结果：`modelChatCalls=1`，`repair={"attempted":true,"accepted":true,"before":2,"after":0}`，最终 `authority="deterministic-router"` | 豁免名单只含 `deterministic-tools`/`deterministic-chat`，漏掉 `deterministic-router`（以及任何未来新增 authority）；`reviewAndRepair` 只按 authority 字符串判断，不看 `delivery.source`，也不接收 `modelConsent` |
| **P0-06** 预算上限失效 | **REPRODUCED** | `:57-65`（`budgetViolation` 签名支持 `tools`）、`:632`、`:840`（调用处未传 `tools`）、`:642`、`:852`（`tools: registry.schemas`）、`:726-734`、`:976-985`（最终返回无事后复核）、`:434`（repair usage 仅累加） | (a) 工具 Schema 实测：25 个工具、`JSON.stringify(schemas)=20,948` 字节 ≈ 5,237 tokens，全部不计入任何预算；占 `MAX_TOTAL_TOKENS_RISK=32,000` 的 16.4%、`MAX_CONTEXT_BYTES_RISK=262,144` 的 8.0%。(b) 脚本化 client 返回 `usage.total_tokens=44,000`（>32,000），结果 `ok=true, harnessStatus="ok", code=null`，答案照常投递 | 预算只在每轮**调用前**检查（`:632`/`:840`），没有一次"响应 usage 事后复核"；单次调用可超上限一整轮；provider 不返回 usage 时 `addUsage` 保持 `null` → `used=0` 永久失明（`agent/src/llm/risk-model.js:39-47`）；repair 调用计入 `result.usage` 但不回灌外层预算 |
| **P1-01** researchId 保存/查询不一致 + 重启不恢复 ownership | **REPRODUCED** | 保存：`agent/src/server.js:986`、`agent/src/unified-gateway.js:32-36`（`principalResearchId`）；查询：`agent/src/unified-gateway.js:130-133`（`getHistory` 用 `researchIdFor`）；ownership：`unified-gateway.js:81-94`、`server.js:976` | 同一 `principal="alice"`、`session="sess-1"`、`company="Synthetic Compute"`、`question="收入质量"`：保存侧 `saveId=4bc3ead8-0f50-433c-a271-12f4370eae69`（`scopedId("alice", [internalSession, …])`），查询侧 `queryId=c59ca3cf-4a70-4523-a47a-e5fd75dd0b7f`（`scopedId("legacy-single-tenant", [scopedId("alice","sess-1"), …])`），`equal=false` | `getHistory` 对非 legacy principal 也应调用 `principalResearchId(principal, scoped, company, question)`；`createResearchOwnership` 是进程内 `Map`，重启即空 → 已持久化的记录对其 principal 变成 404；`railway.json` 未挂 volume（`/runtime/research` 为容器临时盘），Docker 部署重启后 history 本身也丢 |
| **P0-07** 同 principal/session 把 A 公司账簿重标为 B | **REPRODUCED** | `agent/src/operating-research-tool.js:149-152`（`reusedLedger` 只比较 `operatingData`）、`:153-158`（`UNGROUNDED_OPERATING_DATA` 被 `!reusedLedger` 短路）、`:159-167`（`UNGROUNDED_RESEARCH_SCOPE` 被 `!reusedLedger` 短路，company/period/question 一致性检查整体跳过） | 首次：company `"A Corp"` + ledger 在 prompt 中 → `first.ok=true`；第二次 prompt 为纯文本 `"把上面的经营数据按 B Corp 重做一次研究"`（无 JSON）、request 为 `{company:"B Corp", period:"2026-09-30", question:"q1", operatingData:<A 的 ledger>}` → `relabel.ok=true`，`studyBusinessQuestion` 收到 `{company:"B Corp"}` | `reusedLedger` 分支同时绕过"账簿必须来自 prompt"和"company/period/question 必须与同一提交对象匹配"两道检查；`ledgerStore` 只存 `operatingData`，从不记录其所属 company/period/question，因此重标无法被发现 |
| P0-01 附加：流式非流式回退丢失 principal | **REPRODUCED**（静态） | `agent/src/harness/risk-agent.js:819-823` | 回退调用 `askRisk({ prompt, modelConsent: true, sessionId, signal })` 未传 `principal` → 默认 `"legacy-single-tenant"`，随后 `deterministicResult`/`routerRescue`/`runAgentBusinessResearch` 全部落入 legacy 命名空间（`unified-gateway.js:31-36` 明文禁止复用 legacy 命名空间） | 不造成 P0-01（该分支在 consent 门禁之后），但身份降级；同一 session 在 stream/non-stream 两条路径下会得到不同 researchId |

## 3 个最高风险

1. **P0-01 同意门禁可被绕过，且模型文本被贴上确定性标签**（REPRODUCED）。`modelConsent=false` 时，只要确定性路由器返回无 fingerprint 的答案且 `verifyClaims` 找到 ≥1 条 error，`reviewAndRepair` 就会发一次完整模型调用，并把模型改写后的文本作为最终答案，`authority` 仍是 `deterministic-router`、`delivery.mode="deliver-tool"`、`source="tool"`。这是"未同意却触网 + 出处标签造假"的叠加，比单纯的意外调用更严重。
2. **P0-07 跨公司账簿重标**（REPRODUCED）。同一 principal/session 第二次请求只需改 `company`，`reusedLedger=true` 就跳过全部 scope 校验，A 公司的成本/产能/回款数据会被当作 B 公司的研究输入写进确定性台账，并可能形成带 B 公司名的研究快照（`researchHistory.append` 的 scope 检查只看 snapshot 内部一致性，无法识别账本来源）。
3. **P1-01 身份不可持久 / 预算缺 16% 输入**（REPRODUCED）。非 legacy principal 的 `getHistory` 与保存路径哈希空间不同，读不到自己的记录；重启后 `ownership` 清空，即便 history 有持久化也会 404。同时工具 Schema 20,948 字节完全不计入预算，post-hoc 也不校验 usage，32k 上限可被单次 44k 响应直接突破。

## 未做什么

- 未调用真实 DeepSeek/SEC 网络；P0-01 用脚本化 router 与 client 复现，未验证 `routeFinchIntent` 的真实输出在多大比例上会触发 `UNSUPPORTED_NUMBER`（因此"真实生产命中率"未量化）。
- 未做进程级重启实验（P1-01 重启结论来自 `createResearchOwnership` 的进程内 `Map` 与 `railway.json` 无 volume 的静态证据）。
- 未运行完整 `npm test`；未修改任何源码、未提交 git；未评估 P0-01 的流式 SSE 事件层面影响（只看了 `finish` 语义）。
- 未覆盖 `server.js` 中 `/api/v1/finch` 路径的 consent 语义（`:382-397`）与 `/api/v1/research` 的 revision 冲突处理，超出本次范围。
