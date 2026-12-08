# REFORM 02C 独立复核（只读）

- 复核对象：HEAD `0d6d951`（`fix(reform-02b): structured failure feedback with usable evidence`）
- 复核范围：`agent/src/harness/risk-agent.js`、`/api/v1/research` 的 principal 路径、`agent/src/unified-gateway.js`、`agent/src/server.js`、`agent/src/operating-research-tool.js`、`agent/eval/reform02c/run-local.mjs`
- 复核方式：只读代码 + 两处纯函数离线执行（意图分类、research id 推导）；未改源码、未部署、未推送、未读根 `.env`、未调用付费模型
- 结论一句话：**当前 `toolHasEvidence` 判定的是“某次工具调用返回了非空载荷”，不是“回答中的结论被该载荷支持”。`deliver` 在若干意图下把模型散文原样放行并标为 `tool-backed-explanation`，因此“证据支持结论”尚未成立。**

## 0. 输入状态修正（影响可复现性）

任务描述称“工作区有未提交的 `agent/src/harness/risk-agent.js`”。实测：

```
git status --short
?? agent/eval/reform02c/
git log --oneline -1  → 0d6d951
git diff HEAD -- agent/src/harness/risk-agent.js  → 空
```

`risk-agent.js` 在 `0d6d951` 已提交且工作区干净；`0d6d951` 相对父提交只新增 14 行（`failure` 对象）。唯一的未跟踪项是 `agent/eval/reform02c/`。复核期间该目录下出现了 `runs-local.json`（02:19，由并发进程写入，非本次复核产生）；本报告不把它当作已复现证据，只作为“外部工件、未复核”引用。

## 1. Q1：`toolHasEvidence` 与 `deliver` 是否做到“证据支持结论”

### 1.1 判定口径

`toolHasEvidence`（`risk-agent.js:87-100`）是一个**调用级**布尔量，输入只有 `call`，不接收问题、不接收模型回答：

```js
function toolHasEvidence(call) {
  const result = call?.result;
  if (!call?.ok || !result || result.ok === false || result.assessed === false) return false;
  const substantive = (typeof result.answer === "string" && result.answer.trim())
    || result.authoritative
    || (Array.isArray(result.evidence) && result.evidence.length > 0)
    ...
    || (typeof result.status === "string" && ["assessed", "insufficient-evidence", "needs-evidence", "partial-analysis"].includes(result.status))
    ...
}
```

`deliver`（`risk-agent.js:198-314`）只做两件事：判断本轮“有没有”证据、按意图决定是否用模板替换回答。**没有任何一处把模型回答中的数字/期间/归属与工具结果比对**（`citationsFrom` 只收集 fingerprint，`risk-agent.js:319-323`；`lookup_public_company`/`fetch_public_commitments` 没有 fingerprint，引用恒为空）。

因此实际性质是：

> “本轮至少有一次工具调用返回了白名单字段中的非空值” ⇒ 整段模型散文被标记为 `tool-backed-explanation`。

而不是“结论被证据支持”。

### 1.2 五个具体反例（按用户点名的场景）

#### A. 工具返回真实收入，模型编造利润

意图（离线实测）：`"查一下 CoreWeave 2026 年第三季度的收入和净利润。"` → `intent="public-financials"`（semantic）。

- 模型调用 `lookup_public_company` → `{ok:true, facts:[...]}`（`sec-edgar.js:229-240`），`toolHasEvidence` 为 true。
- final answer 分支（`risk-agent.js:603-611`）设置 `authority: "tool-backed-explanation"`。
- `deliver`：`requestsAssessment("public-financials", …)` 为 false → 进入 `risk-agent.js:248` 的早退分支；`requiresToolEvidence` 为 true，但 `.some(toolHasEvidence)` 已为 true → **原样返回**。
- 结果：`ok:true`、`authority:"tool-backed-explanation"`、`citations:[]`，编造的利润与真实收入一起发布。

同一问题若被判为 `facts` 意图，则 `requestsAssessment` 为 true，`publicAssessment`/`validation`/`failedTool` 全不命中，最后落到 `risk-agent.js:311` 的“仍待补资料”模板，**连正确的收入也被丢弃**。同一事实、两种意图、两种相反结果，说明 `deliver` 是意图驱动的，不是证据驱动的。

#### B. 工具返回 null，模型说 0

- 只有 `fetch_public_commitments` 时：其结果键为 `{ok, company, filing, commitments, sources, note}`（`sec-filings.js:407-418`），不含 `answer/facts/evidence/events/announcements/status/TAI/valid` 中任何一项 → `toolHasEvidence` 为 **false**。对 `intent="commitments"`（实测该问句命中 `commitments`），`requiresToolEvidence` 为 true → 即使工具成功，也返回 `UNGROUNDED_ANSWER`。这是**假阴性**：工具明明返回了 filing 与 snippets。
- 若同一轮还调用了 `lookup_public_company`（很常见的组合）→ `.some(toolHasEvidence)` 为 true → `deliver` 早退，模型把 null 说成 0 也作为 `tool-backed-explanation` 发布。这是**假阳性**。

> 同一个证据门：单独用会误杀正确回答，组合用会放行错误回答。

#### C. 工具返回年度，模型说季度

- `lookup_public_company` 的每条 fact 带 `form`（10-K/10-Q）与 `periodEnd`（`sec-edgar.js:218-225`），但 `deliver` 不读取这些字段。
- `assess_public_company` 自己会把季度值 ÷ 月数（`risk-tools.js:352-370` 的 note），但它的结果没有 `authoritative` fingerprint，`deliver` 的确定性渲染分支（`risk-agent.js:239-246`）不覆盖它，回答仍是模型散文。
- 结果：模型把 10-K 年度值写成“本季度”，仍以 `tool-backed-explanation` 发布。

#### D. 工具返回集团，模型归属某业务

意图（离线实测）：`"CoreWeave 集团收入多少，其中 GPU 云业务占比多少？"` → `intent="unclear"`（abstain）。

- `namesEntityOrFigure`（`risk-agent.js:111-120`）对 `CoreWeave` 返回 **false**：ticker 正则只匹配 `\b[A-Z]{2,5}\b`，`CoreWeave` 是混合大小写单词；`GPU` 在 generic 集合内；问句无数字。
- 于是 `requiresToolEvidence("unclear", …)` 为 false → **本轮完全没有证据门槛**。模型零工具调用、直接给出“GPU 云业务占比 60%”也返回 `ok:true`（`authority:"model-explanation-only"`）。
- 即使调用了 `lookup_public_company`（集团 facts），分段归属仍无人核对。

同族问题 `"CoreWeave 的净利润是多少？"` 同样命中 `unclear` + `namesEntityOrFigure=false`，可零工具给出净利润。`"CRWV 的净利润是多少？"` 与 `"CoreWeave 2025 年净利润是多少？"` 则会被门槛拦住。**绕过键是“混合大小写公司名 + 无数字”。**

#### E. 部分工具失败，但顶层 ok

- `deliver` 的 `failedTool` 分支（`risk-agent.js:293-310`）只在 `requestsAssessment` 为 true **且** 没有 `groundedAnswer`/`authoritativeAnswer` 时可达。只要同轮有一个工具返回非空 `answer`（如 `study_business_question`、`run_quant_research`），`risk-agent.js:248` 就早退：`ok:true`、无 `failure`、失败工具只在 `toolCalls[].ok=false` 里可见，回答与 `authority` 不受影响。
- `run_quant_research` 自身在 panel 成功、factor/replay/calibration 失败时仍返回 `ok:true` 且 `answer` 非空（`workflows/quant-research.js:115-128`）→ 一次“半失败”的量化研究本身就算证据。
- 另一条路径：模型失败降级时 `ok:true` + `code:"MODEL_HTTP_ERROR"`（`risk-agent.js:530-536`，测试 `risk-assistant.test.js:162` 亦断言 `ok:true`）。客户若以 `ok` 判成功，会把“模型完全失败”当成成功。

### 1.3 `toolHasEvidence` 的白名单与真实工具载荷不匹配

| 工具 | 成功返回的关键字段 | `toolHasEvidence` | 后果 |
| --- | --- | --- | --- |
| `lookup_public_company` | `facts[]` | true | 可作为任意结论的“背书” |
| `assess_public_company` | `facts[]`, `missingInputs` | true | 同上 |
| `fetch_public_commitments` | `commitments`, `filing`, `sources` | **false** | 成功也被判无证据 |
| `search_filing_texts` | `results[]`, `sources` | **false** | 同上 |
| `verify_credit_events` | `candidates[]`, `verifiedCount` | **false** | 同上 |
| `query_compute_knowledge` | `concept/chains/overview` | **false** | 知识图谱问答被误杀 |
| `study_business_question` | `answer`, `status:"needs-evidence"` | **true** | “没找到证据”也算证据 |
| `validate_draft` | `valid:true`, `missingInputs:[]` | **true** | 校验通过不是事实证据 |
| `run_quant_research` | `answer`, `status:"tool-result"` | **true**（即使内部步骤失败） | 半失败仍算证据 |

两个最刺眼的代码缺陷：

1. `status` 白名单包含 `"insufficient-evidence"` 与 `"needs-evidence"`（`risk-agent.js:96`）——这两个状态的语义是“证据不足”，却被当作“有证据”。
2. `typeof result.answer === "string" && result.answer.trim()`（`risk-agent.js:90`）——任何带一句自然语言摘要的工具都自动满足证据门，与内容无关。

### 1.4 Q1 结论

- **未做到“证据支持结论”**；做到的是“本轮调用过工具且工具返回过非空白名单字段”。
- 唯一真正“丢弃模型文本、用工具结果重写回答”的路径是 `assess_prompt`/`assess_draft` 的 authoritative 渲染（`risk-agent.js:236-246`）。`public-financials` / `commitments` / `research` 这些最需要事实约束的意图反而没有这条路径。
- 门槛既非必要（混合大小写公司名可零工具通过）也非充分（一次 facts 查询可为任意编造背书），并对 4 个工具的成功结果误判为无证据。

## 2. Q2：`failure` / `INTERNAL_WORK_BUDGET_EXCEEDED` / `budgetViolation` 的绕过与失效路径

### 2.1 `failure` 只在一条窄分支产生

`deliver` 的控制流（`risk-agent.js:198-314`）决定了 `failure` 的可达性：

1. `risk-agent.js:216`：`if (result.assessmentTask || !result.ok || aborted) return result;`
   → 所有 `ok:false` 的结果（含全部 budget 码、`MODEL_ABORTED`、`UNGROUNDED_ANSWER`）在这里早退，**永不携带 `failure`**。
2. `risk-agent.js:248`：`if (!requestsAssessment || groundedAnswer || authoritativeAnswer) return result;`
   → `public-financials` / `research` / `scoring-model` / `commitments` 等意图，或任何有 `answer` 证据的轮次，都不进入 `failure` 分支。
3. 只有 `facts`/`csv`/`evidence-pack`（或 `unclear` + 评估正则）且无任何可用回答时，才到达 `risk-agent.js:293`。

可达性矩阵：

| 结果 | 是否带 `failure` |
| --- | --- |
| `INTERNAL_WORK_BUDGET_EXCEEDED` | 否（`ok:false` 早退） |
| `TOOL_CALL_BUDGET_EXCEEDED` | 否 |
| `MODEL_TOKEN_BUDGET_EXCEEDED` / `MODEL_CONTEXT_BUDGET_EXCEEDED` | 否 |
| `MODEL_ABORTED` | 否 |
| `UNGROUNDED_ANSWER` | 否 |
| `SCENARIO_NOT_DELIVERED` | 否 |
| `CASE_CONFLICT` / `CASE_STORAGE_UNAVAILABLE` | 否 |
| 工具失败 + 有任一 `answer` 证据 | 否（248 早退） |
| 工具失败 + 评估意图 + 无可用回答 | **是** |

### 2.2 `retryable` 是死代码

`risk-agent.js:306`：

```js
retryable: code !== "MODEL_ABORTED" && code !== "INTERNAL_WORK_BUDGET_EXCEEDED"
```

但该分支只在 `result.ok` 为 true 时可达；`INTERNAL_WORK_BUDGET_EXCEEDED` 与 `MODEL_ABORTED` 都是 `ok:false`，在 216 行已返回。分支内 `code` 的来源只有 `TOOL_EXECUTION_ERROR` / `INTENT_TOOL_MISMATCH` / `TOOL_NOT_IN_REGISTRY` / 工具自定义码 / `MODEL_HTTP_ERROR` / `MAX_STEPS_EXCEEDED`，都不等于这两个值。**该字段在可达路径上恒为 `true`**，与提交信息“retryability”不符。

同时 `grep -rn "usableTools\|retryable"` 显示除该处赋值外无任何消费者，也无任何测试引用 `failure`（`agent/test/` 下无匹配）。这是“新增 API 契约、无消费方、无测试”。

### 2.3 `INTERNAL_WORK_BUDGET_EXCEEDED` 的实际边界

`toolWork` 只对两个工具声明权重（`risk-agent.js:70-75`）：`run_quant_research=5`、`study_business_question=3`，其余一律 1。因此：

- **反例 1（权重不覆盖真实工作量）**：一轮 16 次 `fetch_public_commitments`（`MAX_TOOL_CALLS_RISK=16`，恰好通过），记账 16 units < 40；实际是 16 次整份 10-K/10-Q HTML 下载 + 全文正则扫描。`lookup_public_company` 同理（tickers + submissions + companyfacts 三次网络请求，weight=1）。预算约束的是“工具名”，不是“内部工作”。
- **反例 2（确定性路由完全不计账）**：`routerRescue`（`risk-agent.js:331-351`）与 `deterministicResult`（`risk-agent.js:363-382`）调用 `deterministicRouter` → `routeFinchIntent`，可以直接执行 `runQuantResearch`（`finch-intents.js:488-493`，内部 5 个工具）或 `runPublicCompanyDeepDive`（`finch-intents.js:472-477`，多工具）。这条路径**不经过** `workUnits`、`MAX_TOOL_CALLS_RISK`、`toolCalls` 预算，只受 `invocationTimeoutMs` 与 HTTP 限流约束。`"跑一下量化研究"` 这类问句在 `modelConsent=false` 时直接走该路径（实测意图 `research`）。
- **反例 3（预算不可回收）**：`workUnits` 是单请求内累计，不跨会话/principal；同一客户端可连续发请求重复同量工作，限流为 30 次/分钟（`security.js:42`）。

### 2.4 `budgetViolation` 的软约束

- `risk-agent.js:56-64` 的 `used` 来自 `totalUsage.total_tokens`，即 provider 回传的 usage。流式路径虽请求了 `stream_options.include_usage`（`model-gateway.js:80`），但 provider 可忽略；一旦 usage 缺失，`used=0`，32k token 上限退化为“输入字节 / 4 ≤ 32k”的代理。
- `reservedOutputTokens` 在两个调用点都未传入（默认 0，`risk-agent.js:509`、`714`），单轮输出不受预算约束，只受 provider `max_tokens` 约束。
- 预检 `estimatedTokens(messages)` 会把历史 tool 结果一起估算，因此工具结果膨胀会触发 `MODEL_TOKEN_BUDGET_EXCEEDED`；这部分是有效约束。

### 2.5 Q2 结论

- `failure` 结构存在但覆盖面远小于“失败反馈”的语义，且 `retryable` 恒真、无测试、无消费方。
- `INTERNAL_WORK_BUDGET_EXCEEDED` 只约束“模型发起的、权重表覆盖的两个工具”，不约束真实内部工作量，也完全不约束确定性路由路径。
- `budgetViolation` 对 provider usage 有硬依赖，输出 token 未预留。

## 3. Q3：`/api/v1/research` principal 隔离与 `shared bearer` 边界

### 3.1 认证/身份矩阵（`server.js:1138-1180`）

- `principal = gatewayIdentity(req)` 只从 `FC_GATEWAY_API_KEYS` 映射（`unified-gateway.js:42-69`）；未配置则恒为 null → `"legacy-single-tenant"`。
- 受保护 API：`(principal && principalRoute) || bearerAuthorized(shared)` 二者其一即可通过。
- `/api/v1/gateway*`：auth 开启且无 principal → 403 `GATEWAY_PRINCIPAL_REQUIRED`（`server.js:1162-1163`）。**这条边界是清楚的**：shared bearer 不能用 gateway。

### 3.2 `shared bearer` 在 research 上是跨 principal 的超级读/写者

`server.js:812-818`：

```js
const principal = context.principal || "legacy-single-tenant";
if (principal !== "legacy-single-tenant" && !context.researchOwnership.owns(principal, id)) {
  return 404;
}
const history = context.researchHistory.get(id);
```

`server.js:823-829` 的写入路径同样只在 `principal !== legacy` 时检查 ownership。于是**持有 shared bearer 的调用方 principal 为 legacy，ownership 检查被整体跳过**：

- `GET /api/v1/research/{aliceResearchId}`：200，可读任意 principal 的记录（只要知道 id）。
- `POST /api/v1/research` 携带 `researchId` + `expectedRevision`：可向任意 principal 的记录追加版本。

注释（`server.js:812-814`）说 shared bearer “never accepted as proof that the caller owns an ID that was created by another principal”，但代码不是“要求证明”，而是“根本不要求”。这与 `unified-gateway.js:7` 的硬约束“共享 Bearer 只代表 legacy single-tenant，不得冒充独立 principal”在效果上不一致（不是冒充，是越权）。id 是 32 hex 派生的 UUID v4，不可猜，所以风险取决于 id 是否外泄；但边界本身没有在代码或文档中定义成“operator 可跨租户”。

### 3.3 `researchOwnership` 重启后丢失

`unified-gateway.js:81-94`：`createResearchOwnership()` 是进程内 `Map<principal, Set<id>>`，注释放明“multi-instance deployment needs a shared store”。而 `researchHistory` 在设置 `FC_RESEARCH_HISTORY_DIR` 时是落盘的（`research-history.js:69-90`）。重启后：

- 磁盘上的记录仍在；
- `owns(principal, id)` 恒为 false；
- principal 自己的 `GET` 与带 `researchId` 的续写全部 404。

即“持久化的研究记录在每次重启后对创建者不可见”，且只有 legacy（shared bearer）还能按 id 读到。最小修复不是重构：把 owner 写进 checkpoint 记录（`record = { revision, history, owner }`）并在读路径比较 `owner === principal`，可同时修掉 3.2 的越权读（legacy 读到非 legacy 记录时可按 owner 判定）。

### 3.4 `/api/v1/research` 的正向 principal 路径没有登记 ownership

`server.js:1117-1119` 把 `studyBusinessQuestion: runBusinessResearch` 放进 context；`serveResearch`（`server.js:241-258`）用的就是它。只有 `runAgentBusinessResearch`（`server.js:981-994`，注入给 operating-research 工具）会调用 `researchOwnership.record`。

后果：principal 通过**公开文档路径** `POST /api/v1/research` 创建记录后，再用自己的 token `GET /api/v1/research/{id}` 会 404（因为从未 record）。principal 隔离变成“写后不可读”，而测试 `reform-01.test.js:196-209` 只覆盖了 gateway/tool 路径，没有覆盖该组合。

### 3.5 `createUnifiedGateway.getHistory` 对非 legacy principal 恒 404（已离线复现）

`unified-gateway.js:130-133`：

```js
const scoped = principal === LEGACY_PRINCIPAL ? sessionId : scopedId(principal, sessionId);
return history.get(researchIdFor(scoped, company, question));   // 注意仍是 researchIdFor（内含 LEGACY_PRINCIPAL）
```

而工具的写入路径是 `principalResearchId(principal, internalId, company, question)`（`server.js:985`），对非 legacy 使用 `scopedId(principal, [...])`。两者外层 principal 不同 → id 不同。离线执行（纯函数，无网络）：

```
toolId 5af40483-0e50-4fe7-a1c1-a13924cd7ebe
histId 14facce8-aab4-4720-a109-cdb9a9a875ad
match false
legacy match true
```

即 `POST /api/v1/gateway/history` 对任何非 legacy principal 永远返回 404，即使记录刚由同一 principal 创建。这是 principal 隔离提交（`e35bf1c`）引入的功能缺陷，测试未覆盖。

### 3.6 `sessionLedgers` 无 TTL、无容量上限

`server.js:978`：`const sessionLedgers = new Map();`，注释只说明“进程内、重启后请用户重发”。使用点 `operating-research-tool.js:149-152/191`：

```js
const ledgerKey = `${context.principal || "legacy-single-tenant"}|${context.sessionId}`;
...
ledgerStore.set(ledgerKey, request.operatingData);
```

- 没有 TTL（会话本身是 30 分钟 TTL、100 条上限，`TtlSessionStore`），没有条目数上限，没有字节上限。
- 每个条目是用户提交的原始 `operatingData`（请求体上限 64KB，`server.js:71`），每条会话一份，永不回收。
- `sessionId` 可由调用方自造（`X-FlowCredit-Session` 或 body），因此可持续制造新 key。按 30 次/分钟限流 × 64KB 估算，单 IP 每小时可堆积约 115MB，且不随会话过期释放。
- 这也意味着“证据复用”的生命周期比会话记忆长得多，与设计注释“same boundary as sessions”不符。

### 3.7 配置级边界：shared key 与 principal key 未做互斥

`security.js:30-48` 只校验 `FLOWCREDIT_API_KEY` 长度；`unified-gateway.js:56-61` 只校验 principal 之间 key 唯一。两者没有交叉检查。若部署把 `FLOWCREDIT_API_KEY` 设为某个 principal 的 secret，则任何持有 shared bearer 的调用方会被 `gatewayIdentity` 识别为那个 principal（`server.js:1138`），从而在 gateway 路由上获得 principal 身份。这正好绕过 `server.js:1162` 的 403 设计。最小修复：启动时拒绝 `digest(FLOWCREDIT_API_KEY)` 与任一 gateway key digest 相等。

### 3.8 Q3 结论

- gateway 路由的 principal 边界清楚；research 路由的 shared-bearer 边界不清楚（legacy 无 ownership 检查）。
- ownership 是进程内索引，重启丢失，且与落盘 history 的生命周期不一致。
- `sessionLedgers` 无 TTL/容量上限，是明确的内存增长面。
- 另有两处未覆盖的功能缺陷：公开 research 路径不登记 ownership；gateway history 对非 legacy principal id 推导错误（已离线复现）。

## 4. 问题表（P0/P1/P2）与最小修复建议

> 原则：不引入新架构层，只做局部判定/字段/生命周期修补。

| 级别 | 问题 | 位置 | 最小修复建议 |
| --- | --- | --- | --- |
| **P0** | `toolHasEvidence` 是调用级存在性判定；`deliver` 在 `public-financials`/`research` 等意图下把模型散文原样放行并标 `tool-backed-explanation`。真实收入 + 编造利润、年度→季度、集团→业务均可不被拦截 | `risk-agent.js:87-100`、`221-227`、`248-257`、`609` | 对这两类意图复用已有的确定性渲染模式：从 `lookup_public_company` 的 `facts[]`（含 `form`/`periodEnd`）生成事实表作为主回答，模型文本降级为 `explanation`；仅当存在 `assessmentFingerprint` 或该事实表时才允许 `authority:"tool-backed-explanation"` |
| **P0** | `toolHasEvidence` 把 `"insufficient-evidence"`/`"needs-evidence"` 与任意非空 `answer` 当作证据；`study_business_question` 在“未取得任何公开事实”时即可为后续编造背书 | `risk-agent.js:90-96` | 从 status 白名单移除这两个反向状态；`answer` 只在工具同时返回可核对的结构化载荷（`facts/evidence/events` 或 fingerprint）时才算证据 |
| **P1** | 混合大小写公司名 + 无数字时 `namesEntityOrFigure` 为 false，`unclear` 意图零证据门槛（`"CoreWeave 的净利润是多少？"` 可零工具回答） | `risk-agent.js:111-129` | 在 `requiresToolEvidence` 的 `unclear` 分支补充“事实性问句”判定（如 `多少/是多少/收入/利润/营收/占比` 等），或把 proper-noun 正则从 `[A-Z]{2,5}` 扩展为 `[A-Z][A-Za-z0-9&.-]{2,}`（排除 generic 集合） |
| **P1** | 4 个工具的成功结果被判为无证据：`fetch_public_commitments`、`search_filing_texts`、`verify_credit_events`、`query_compute_knowledge`；`commitments` 意图因此必被 `UNGROUNDED_ANSWER` 误杀 | `risk-agent.js:87-100` | 白名单补充这四类载荷的判别（`commitments`/`results`/`candidates+verifiedCount`/`concept.facts`），或改为“工具声明 `evidence:true` + 统一 `evidenceFields`”的最小约定 |
| **P1** | `failure` 只在一条窄分支产生；budget/abort/ungrounded/场景未交付均无结构化失败；`retryable` 恒真；无测试、无消费方 | `risk-agent.js:216`、`293-310` | 在 `finish` 出口统一构造 `failure`（`code/tool/message/usableTools/retryable`），按 `!ok` 与 `code` 分类；补 3 条离线脚本测试（budget、ungrounded、partial failure） |
| **P1** | `INTERNAL_WORK_BUDGET_EXCEEDED` 只覆盖 2 个工具的静态权重；确定性路由（`routerRescue`/`deterministicResult`）执行重型工具完全不计账 | `risk-agent.js:70-75`、`331-351`、`363-382`、`finch-intents.js:472-493` | 给路由路径传入同一个 `workUnits` 计数器（把 `routerRescue` 的返回加一次权重），并对下载型工具（commitments/lookup/filing search）声明 >1 权重；不改变现有阈值 |
| **P1** | `researchOwnership` 进程内、重启丢失；落盘记录重启后对创建者 404 | `unified-gateway.js:81-94`、`server.js:975` | 在 research checkpoint 记录中写入 `owner`，读路径比较 `owner === principal`；同时消除 shared-bearer 无条件跳过 |
| **P1** | shared bearer（legacy）在 `/api/v1/research` GET/POST 跳过 ownership，可跨 principal 读写已知 id | `server.js:812-829` | 与上一条一起修：legacy 读取非 legacy 记录时也按 `owner` 拒绝（或显式引入 `FC_OPERATOR_PRINCIPAL` 作为唯一跨租户身份） |
| **P1** | 公开 `POST /api/v1/research` 不登记 ownership，principal 写后不可读 | `server.js:1117-1119`、`241-258` | 在 `serveResearch` 成功保存后调用 `researchOwnership.record(context.principal, id)`；与工具路径复用同一登记函数 |
| **P1** | `getHistory` 对非 legacy principal 推导出不同 researchId，恒 404（已离线复现） | `unified-gateway.js:130-133` | 改为 `history.get(principalResearchId(principal, scopedId(principal, sessionId), company, question))`，即与写入路径同一函数 |
| **P1** | `sessionLedgers` 无 TTL/容量/字节上限 | `server.js:978`、`operating-research-tool.js:149-152/191` | 换成 `TtlSessionStore`（复用现类：`ttlMs=会话 TTL`、`maxEntries=MAX_SESSIONS_RISK`），会话结束时删除 |
| **P2** | budget 结果无 `failure`；`budgetViolation` 依赖 provider usage，输出 token 未预留 | `risk-agent.js:56-64`、`506-512`、`714-717` | 给两个预算分支传 `reservedOutputTokens`（如 `maxTokens`）；usage 缺失时按估算值计入 |
| **P2** | `run_quant_research` 在内部步骤失败时仍 `ok:true` + 非空 `answer`，被当作证据 | `workflows/quant-research.js:115-128` | 在返回体加 `partial: steps.filter(!ok).length>0`，`toolHasEvidence` 对 `partial` 降级 |
| **P2** | shared key 与 principal key 未互斥，配置相同即 shared bearer 获得 principal 身份 | `security.js:30-48`、`unified-gateway.js:42-69` | 启动时交叉校验 digest，冲突即 `INVALID_SECURITY_CONFIG` |
| **P2** | `/api/v1/research` 的 idempotency 键未按 principal 作用域（`research-v1:<key>`），同 key 同 body 可命中他人的存储结果 | `server.js:249-256` vs `server.js:537-562`（gateway 已按 principal 作用域） | 键改为 `research-v1:${principal}:${key}` |
| **P2** | `/api/v1/research` 允许 `modelConsent:true` 触发嵌套模型调用（`chooseEvidence`），该调用不进入 harness 的 token/审计预算 | `business-research.js:170-195`、`server.js:1052-1054` | 在公开 research 路径强制 `modelConsent:false`（与工具路径一致），或把该调用纳入 usage 统计 |
| **P2** | `run-local.mjs`：`directModel` 的 `maxTokens` 形参被硬编码 400 覆盖；输出只给全局 `evidence:"REAL_MODEL_LOCAL"`，B 实际是 `OFFLINE_DETERMINISTIC`；无按题证据核对，仅记录文本与工具名 | `run-local.mjs:45-53`、`131` | 删除未用形参；逐行标注 A/C/M=`REAL_MODEL_LOCAL`、B=`OFFLINE_DETERMINISTIC`；补一列“答案数字是否出现在工具输出中”的离线检查 |

## 5. 证据级别（哪些结论只能这样标）

| 结论 | 级别 |
| --- | --- |
| 意图分类结果（`public-financials`/`unclear`/`commitments` 等四个样例） | `OFFLINE_DETERMINISTIC`（执行 `classifyDeterministicIntent`，无网络） |
| `getHistory` 与工具写入的 researchId 不一致 | `OFFLINE_DETERMINISTIC`（执行 `principalResearchId/researchIdFor/scopedId`，无网络） |
| `toolHasEvidence` 真值表、`deliver` 分支可达性、`failure`/`retryable` 死代码、白名单与工具载荷匹配 | `CODE_READ`（静态阅读；未构造执行用例） |
| shared bearer 跨 principal 读写、ownership 重启丢失、`sessionLedgers` 无上限、key 未互斥 | `CODE_READ`（静态阅读；未做端到端复现） |
| 真实模型的编造率、年度/季度误标率、集团/分部误归属率 | `NOT_RUN`（未调用任何模型；`run-local.mjs` 未由本次复核执行） |
| `run-local.mjs` 的 A/B/C/M 对比结论 | `NOT_RUN`；目录中的 `runs-local.json` 是并发进程产物，仅含 2 题，**未复核**，不得作为证据引用 |
| 多进程/重启后的 ownership 行为 | `NOT_RUN`（无部署、无重启实验） |
| `sessionLedgers` 的实际内存增长曲线 | `NOT_RUN`（未做压测；仅按 64KB 上限与限流推算） |
| shared bearer 跨租户读写的端到端 HTTP 复现 | `NOT_RUN`（未启动服务、未读根 `.env`） |
| 修复后的效果 | `NOT_RUN`（本报告不实施修改） |

## 6. 复核边界声明

- 未修改任何源码；本文件是唯一新增文件。
- 未部署、未推送、未读根 `.env`、未调用付费模型。
- 未运行 `agent/eval/reform02c/run-local.mjs`；其 `runs-local.json` 为复核期间并发出现的外部工件。
- 本报告不评价模型本身的回答质量，只评价 harness 对模型输出的治理路径。

## 7. 给下一轮的最小验收建议（不改架构）

1. 为 `deliver` 增加 4 个离线断言（不需要模型）：真实收入+编造利润、null→0、年度→季度、集团→分部，各自期望“不得返回 `tool-backed-explanation`”。
2. 为 `failure` 增加 3 个离线断言：budget 码、`UNGROUNDED_ANSWER`、partial tool failure；当前前两者必然失败，正好锁定缺口。
3. 为 principal 路径增加 2 个离线断言：`POST /api/v1/research` 后 `GET` 同 principal 应 200；`POST /api/v1/gateway/history` 对非 legacy principal 应命中刚写入的记录（当前为 404）。
4. 所有在线/模型质量结论继续保持 `ONLINE_MODEL=NOT_RUN`，直到有可复现的本地或受控模型运行记录。
