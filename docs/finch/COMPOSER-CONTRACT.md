# Finch Composer Contract — FlowCredit

**版本**：`flowcredit.finch_chat/v0.1` · **日期**：2026-12-07
**端点**：`POST /api/v1/finch` · **Schema 发现**：`GET /api/v1/finch/schema` · **人面入口**：`GET /finch-chat`
**对应 Finch 文档**：Agent Integration Documentation（2026-11-20）的 Direct API（P4）与 Buyer chat composer 两节。

> 本契约只做**输入归一化与输出投影**：不评分、不改引擎、不写权威字段。数字来自 `flowcredit.risk_result/v0.2.1`。

---

## 1. 为什么需要这个端点

Finch 只有在输入 schema 是精确 composer 形状时才渲染聊天输入框：

- 根对象**只有一个**属性 `content`
- `content` 是非空数组，items 的 `oneOf` 里包含 `{"type":"text", ...}`

既有 `/api/v1/assess` 的根是 `draft`，`/api/v1/research` 的根是 `company/period/question`，都不满足这一形状，Finch 会退化成 JSON 文本框。`/api/v1/finch` 提供 composer 形状，内部复用同一条确定性管线。

## 2. 输入

Schema：`agent/contracts/finch-chat-input.schema.json`（843 字节，2020-12，无 `$ref`）。

```json
{
  "content": [
    { "type": "text", "text": "请评估一家 AI 推理服务商，H100 4200 小时，月收入 100000 美元……" }
  ]
}
```

规则：

- 只接受 `text` part；`image` / `file` / `video` 一律 400，不静默丢弃。
- 根对象其他字段一律 400。
- 多个 text part 按顺序用换行拼接。
- 拼接后文本 1–10,000 字符（与 Finch 文档的 10,000 Unicode 字符上限一致）。
- 请求体上限 64 KiB。
- 认证：`AUTH_ENABLED=true` 时要求 `Authorization: Bearer <token>`。
- 幂等：可选 `Idempotency-Key`（1–128 URL-safe 字符）；同键同 payload 重放原结果并返回 `Idempotency-Replayed: true`，同键不同 payload 返回 409。
- 多轮会话：可选 `X-FlowCredit-Session` header（1–80 字符）。会话 id 放在 header 而不是 body，因为 composer 根对象只能有 `content`；body 里加 `sessionId` 会被 Finch 判定为非聊天形状。同一 session 下后续轮次自动合并草稿（30 分钟 TTL），并记住最近查询的公开公司（例如先查 CoreWeave，再问“那它的现金呢？”会沿用该公司并按指标过滤 SEC facts）。未带该 header 即单轮独立请求。
- 会话 header 非法（空、超 80 字符）返回 400 `INVALID_SESSION`。

## 3. 输出

Schema：`agent/contracts/finch-chat-output.schema.json`（3,593 字节，2020-12，无 `$ref`）。

```json
{
  "ok": true,
  "apiVersion": "flowcredit.api/v1.1",
  "schemaVersion": "flowcredit.finch_chat/v0.1",
  "requestId": "fc-...",
  "timestamp": "2026-12-07T00:00:00.000Z",
  "data": {
    "status": "insufficient-evidence",
    "answer": "……",
    "TAI": 93.8,
    "CCI": 929,
    "riskGrade": "A",
    "decisionStatus": "insufficient-evidence",
    "readinessStatus": "limited",
    "missingInputs": ["monthlySeries", "……"],
    "nextStep": "Complete history and cross-check inputs.",
    "inputFingerprint": "sha256:…",
    "assessmentFingerprint": "sha256:…"
  }
}
```

投影规则（`agent/src/finch-chat.js`）：

| 字段 | 来源 | 缺失时 |
|---|---|---|
| `status` | chat pipeline 的 `status` | `invalid-input` |
| `answer` | `answer`，回退 `message` | 固定占位句 |
| `TAI` / `CCI` | 仅在 `Number.isFinite` 时写入 | 省略（压缩层丢弃 null） |
| `riskGrade` / `decisionStatus` / `readinessStatus` | 非空字符串 | 省略 |
| `missingInputs` | 去重、最多 40 项 | 省略 |
| `nextStep` | 第一条有 `message` 的 `requiredActions` 原文 | 省略 |
| `inputFingerprint` / `assessmentFingerprint` | 引擎输出 | 省略 |

**不做**：不补 0、不补 null、不改写引擎文案、不新增结论。

`data.status` 枚举：`assessed`、`insufficient-evidence`、`help`、`small-talk`、`tool-result`、`unsupported-scope`、`no-assessment`、`scenario-unavailable`、`ungrounded-external-fact`、`invalid-input`、`case-conflict`。
`data.tool` 可选，仅 `tool-result` 时出现（`lookup_public_company` / `what_if` / `replay_report` / `calibration_report` / `check_predictions` / `fetch_public_commitments` / `query_compute_knowledge` / `factor_report` / `build_scoring_model`）。
`data.modelUsed` / `data.model` 可选，仅在模型编排开启且实际调用 DeepSeek 时出现。
`data.harnessStatus` / `data.authority` / `data.code` / `data.deliveryMode` 用于表达模型编排、拒绝和降级边界；`data.evidence` 是证据摘要（types/factCount/unverifiedExternalFact），不是结论证明。

## 4. 响应上限

- 契约上限 65,536 字节；超出返回 502 `RESPONSE_TOO_LARGE`。
- 输出在发送前过一次本地 schema 校验；不通过返回 502 `CHAT_OUTPUT_INVALID`。
- 实测：完整 19 字段 JSON 一轮返回 1,995 字节；自然语言一轮 1,954 字节。

## 5. Finch P4 配置建议

### 可选单轮预览授权（默认关闭）

若 Publisher 只转发认证请求头，可在经过发布验收后显式设置 `FC_FINCH_TEXT_CONSENT_ENABLED=true`（要求 `AUTH_ENABLED=true`）。只影响受保护的同步 composer 入口，不改变 Schema。请求须只有一个 text part，第一行是以下原句之一，后续另起一行填写问题：

- 我同意将本次问题及必要研究上下文发送给 DeepSeek API。
- I consent to sending this request and necessary research context to the DeepSeek API.

**Finch 上架页及连接测试的单轮示例**（仅在本人同意时使用，第二行可替换，不提交敏感信息）

```text
我同意将本次问题及必要研究上下文发送给 DeepSeek API。
请解释经营收入的含义。
```

```text
I consent to sending this request and necessary research context to the DeepSeek API.
Explain revenue.
```

两行在同一个 text part 内，忽略首尾空白及授权行两端空白。不得自动补齐授权。下方控制台快捷问题不能单独用作生产预览的测试输入。

预检和正式调用均保留非成功 HTTP 状态。缺少首行授权返回 MODEL_CONSENT_REQUIRED，只有授权返回 FINCH_QUESTION_REQUIRED，多段文本返回 FINCH_SINGLE_TEXT_REQUIRED，携带会话或幂等标识返回 FINCH_STATE_UNSUPPORTED。请在调用方保留 requestId 和 error.code，并仅展示已知安全的指引。若平台只显示通用拒绝，按 Run ID 向平台索取 UTC 时间、阶段、HTTP 状态、响应 requestId 与 error.code，不收集正文、认证头或密钥。切勿以成功响应包装拒绝。

缺少授权、空问题、多 text part、会话或幂等 header 均拒绝。该模式要求实际模型参与，密钥缺失或模型未参与不得作为成功模型回答返回。HTTP 断连/超时会发出取消信号。公开演示不会因授权文本而调用模型。不得提交敏感数据。此模式不证明独立买方身份，也不提供跨请求记忆或重试去重；Finch 实际转发、模型调用、全局费用限额和生产准入仍须独立验收。

### Finch-only 发布模式与持久化预算

生产预览必须另启用 FC_FINCH_RELEASE_ONLY=true，同时启用上述文本授权、AUTH_ENABLED=true，固定 FC_AGENT_MODEL 为 deepseek-flash、DEEPSEEK_BASE_URL 为 https://api.deepseek.com。此模式只开放 GET /health、GET /ready、GET /api/v1/finch/schema、POST /api/v1/finch。其他 HTTP 入口返回 404，包括旧研究历史、stream、gateway、public demo 和旧评估接口。内部非模型工具仍可按既有规则使用；独立注记模型禁用。健康状态仅说明配置和配额可用，不证明真实模型可达。

模型 transport 在实际发出每次请求之前检查固定 endpoint/model、序列化请求 128 KiB、输出 2000 tokens、非流式，并持久化一个不可退回的预约槽。首发固定 DeepSeek 非思考模式（现有工具调用回放没有 reasoning_content）。失败、超时、重试及修复调用也消耗槽；没有自动退款或重置。凭据及业务文本不落预算账本。费用单位为微美元：1 USD = 1,000,000 微美元；FC_FINCH_INPUT_RATE_MICROUSD 与 FC_FINCH_OUTPUT_RATE_MICROUSD 为每 token 的保守费率假设。每槽预约额为 (131072+4096)*输入费率+2000*输出费率。FC_FINCH_BUDGET_MICROUSD 决定槽数（向下取整，1..1000）。

FC_FINCH_BUDGET_DIR 必须由运维明确指向已存在、持久化、可写且受保护的绝对目录。运维在获得预算及资源授权后，仅首次创建 policy.json，内容须与 agent/src/llm/finch-budget.js 的 finchBudgetPolicy(env) 返回值完全一致。服务不自动创建或重置策略。预约文件使用独占创建及 fsync；仅保留元数据收据，未知费用保留预约，观测到 provider usage 超出边界时写入 HALTED 并阻止后续预约。启动及每次预约校验策略；策略不匹配或账本不可用拒绝模型调用。

本机制约束经此 transport 的请求次数及保守预约金额，并非供应商账单的绝对硬封顶。必须验证持久卷跨重启/部署保持、单一部署边界、真实 provider 计费及 max_tokens 语义；严禁删除预约文件或重建空账本以恢复调用。服务端请求上限不替代供应商账户/专用项目费用限制。策略及配额续期需要单独人工授权。真实模型、Finch 买方、Docker 和生产卷验证单列，不得以脚本测试替代。

### 运营模式：追加预算授权（可选，默认保持原验收模式）

FC_FINCH_OPERATING_BUDGET_MICROUSD 是累计授权预约预算（包含原始预算，而非每次追加额）。原始 FC_FINCH_BUDGET_MICROUSD、费率、policy.json、所有 reservation/receipt 保持不变。新增额度由人工批准后，运维在停止接收请求、确认无在途调用、无 HALTED、无未结算预约的情况下，使用当前候选版本中的专用 CLI：

    node scripts/finch-budget-grant.js CURRENT_MICROUSD TARGET_MICROUSD APPROVAL_ID

CLI 只追加 grant-N.json；授权编号唯一，预算严格递增，固定费率与单槽预约额不变，累计槽数不超过 1000。授权记录包含前一记录（首条为原始 policy.json）的 SHA-256、前后累计预算、授权编号、序号与时间。CLI 不读取真实密钥、不调用模型、不提供 HTTP 入口。授权编号是运维记录，不是密码学签名或 Human 授权的独立证明。不得把任意编号当作费用授权。必须验证独立批准的金额与部署环境中的累计预算完全一致；链缺失、不匹配、重复授权编号、回退或账本异常均拒绝准入。追加与部署配置不匹配期间允许维护停机，不回退至忽略授权链的旧版本。

运营模式对每个研究请求要求至少 9 个剩余预约槽（4 轮 * 2 次含重试 + 1 次修复），在同一受保护持久卷上通过独占 invocation.lock 串行准入；实际调用按原机制逐次消耗，不预扣全部 9 槽。每次研究独立 transport 上限为 9 次，未使用容量留给后续请求。另一个请求进行中返回 429 FINCH_BUSY，容量不足、配置不匹配、HALTED 或缺少回执时拒绝新研究并返回 503（FINCH_CAPACITY_UNAVAILABLE）。不会自动退款、重置或续期。未知费用仍按原预约全额占用；只有完成回执落盘才允许新调用。HTTP 超时不提前释放仍在执行的研究锁。进程异常退出可能留下持久锁；不得定时自动解锁，需运维确认旧进程和在途请求均已停止，核对预约/收据与 provider 计费，再独立批准恢复操作。禁止通过删除预约记录恢复容量。

Railway /health 保持进程存活检查；运营模式 /ready 在模型未配置、额度不足、锁占用或账本不可用时返回 503，其他情况下返回 200；就绪不等于模型实际在线或完整经济研究质量。运营模式另开放受现有 Bearer 鉴权保护的 POST /api/v1/finch/preflight，复用 invocation 的输入、显式授权、无会话验证及容量检查；可用时返回顶层 accepted:true，不触发模型、不预留槽、不持有锁。Finch 官方 Direct API 文档（2026-11-20）规定可选 Preflight 在 Call Right 预约之前检查准确输入。建议将 Finch Health URL 配置为 /ready，Preflight URL 为上述接口，Method POST；保持 Railway 自身 Health 为 /health。预检只是瞬时判断，不能消除预检后并发竞争，也不能保证拒绝请求一定无扣费。正式发布前须完成新配置的完整连接测试，并确认不可用时购买限制、429/503 的扣费/退费规则、排队及失败补偿行为。若无法验证，不得宣称持续可用或保证买方不受损。运维需要有维护窗口、人工批准追加额度、暂停商品与失败补偿方案。仅支持受控单服务实例和可信持久卷，不能防止具有管理员权限的人删除或重写全部历史账本，也不是绝对供应商账单上限。

| 设置 | 值 |
|---|---|
| Delivery type | P4 Direct API（`direct_api_v1`） |
| Invocation URL | `https://<host>/api/v1/finch` |
| Health URL | `https://<host>/health`（匿名 GET，恰好 200） |
| Schema 发现 | `https://<host>/api/v1/finch/schema` |
| Authentication | Bearer（在 Finch 侧配置凭据） |
| Content-Type | `application/json` |
| Input schema | `agent/contracts/finch-chat-input.schema.json` |
| Output schema | `agent/contracts/finch-chat-output.schema.json` |
| 提示词上限 | 10,000 字符 |
| 超时 | 服务端默认 30s（`INVOCATION_TIMEOUT_MS`），Finch 侧 `timeoutSeconds` 建议 ≥30 |

> 现有信用评估 listing 使用的是 `/api/v1/assess` + `draft` 契约，与本 composer 契约**不同**。两者不能混用同一份 schema；切换时调用地址与两份 schema 必须同时更新，或注册独立的 research/chat listing。

## 6. 尚未完成（Finch 上线前）

1. **头像视频**：Finch 要求 MP4/WebM ≤ 20 MB，仓库内没有；需运营侧提供并上传后才能创建 version。
2. **线上部署**：`external-alpha-v0.2.3` 已部署到 Railway；Finch listing 仍需把旧 `/api/v1/assess` 切到 `/api/v1/finch`。
3. **实时合约测试**：必须对目标 draft version 跑通 Finch 的 live contract test；本研究契约里记录的仍是 pending。
4. **限流/配额**：P4 无自动重试；Bearer API 有固定窗口限流，公网页面入口另有按 IP 的分钟/日限额，但尚无按 Finch 租户的配额。

## 7. 人面入口 `/finch-chat`

- 快捷示例：查 CoreWeave 收入 / 评估 CoreWeave / 评估示例运营商 / 回款率降到 85% / 回放历史表现 / 校准表。
- 所有能力集中在对话框内：点「能力」或按 `/` 打开能力菜单，选中模板直接填入输入框，不跳转页面；覆盖数据发现、信用评估、研究裁决、回放、校准、预测裁判、知识图谱。
- 工作流入口：能力菜单顶部列出 `company-quick-assessment` / `public-company-deep-dive` / `quant-research`；自然语言 `评估 CoreWeave`、`深挖 CoreWeave`、`跑一下量化研究` 路由到同一套 `agent/src/workflows/`，可用 `GET/POST /api/v1/workflows` 直接调用。
- 公司名 + 评估/风险且未给经营数据时，先自动查 SEC（`assess_public_company`），返回公开 facts + 资本结构 overlay，只问公开源没有的 ≤3 项经营字段；partial draft 留在 session。
- 会话 id 与会话记录存在浏览器 `sessionStorage`；刷新页面保留当前会话，点「新对话」清空并换新 session。
- `Enter` 发送，`Shift+Enter` 换行；发送中禁用输入与按钮。
- 工具结果会显示 `工具` 徽章；评估结果继续显示 TAI/CCI/等级/缺口/指纹。
- **公网页面不接触 API Key**：页面调用同源 `POST /api/web/finch`，服务端持有 `FLOWCREDIT_API_KEY` 并带 Bearer 转发；该入口只走确定性路由，忽略浏览器传来的 `X-FlowCredit-Model-Consent/Required`，不会消耗 DeepSeek 额度。
- 公开入口按客户端 IP 限流：`PUBLIC_DEMO_MAX_REQUESTS` 次/分钟（默认 20）+ `PUBLIC_DEMO_DAILY_MAX` 次/天（默认 200）；生产必须显式设置 `PUBLIC_DEMO_ENABLED=true`。
- 本地 `localhost` 访问时保留「本地实时」SSE 模式；公网部署隐藏该模式，避免匿名模型调用。

## 9. 模型编排（DeepSeek）

`/api/v1/finch` 的模型编排仍由调用方显式开启，页面公网入口不开启：

```http
X-FlowCredit-Model-Consent: true
X-FlowCredit-Model-Required: true
```

- `Required: true` 表示**禁止回退**：DeepSeek 未配置、调用失败或没有实际发生模型调用时，返回 503/502 错误，不返回确定性答案。
- 直接调用 `/api/v1/finch` 的 API 客户端仍默认确定性；只有带 `X-FlowCredit-Model-Consent: true` 才走 agent 循环，带 `X-FlowCredit-Model-Required: true` 才强制不可回退。
- `/finch-chat` 的「本地实时」模式只在 localhost 显示，调用 `/api/v1/finch/stream`；公网页面固定确定性。
- 开启后，本轮交给 `harness/risk-agent.js`（有界 4 步、22 工具、consent 门禁），模型通过 DeepSeek 的 OpenAI-compatible API 做工具选择与解释。
- 环境变量（由部署方在 gitignored `.env` 或平台 secret 中配置）：

```text
DEEPSEEK_API_KEY  # 由平台 secret 注入
DEEPSEEK_BASE_URL=https://api.deepseek.com
# risk agent 可选模型；不设置时 risk-client 默认 deepseek-chat
FC_AGENT_MODEL=deepseek-chat
```

- 输出新增可选字段：`data.modelUsed`（boolean）与 `data.model`（模型名）。权威数字仍从工具调用的 `authoritative` 搬运，不从模型文本解析。
- Finch P4 是否转发这两个自定义 header 未验证；不转发时平台侧保持确定性路径。

## 10. 实时对话反馈（SSE）

`POST /api/v1/finch/stream` 是同一 composer 输入的流式版本，用于本地 / 托管对话页：

```http
POST /api/v1/finch/stream
X-FlowCredit-Model-Consent: true
X-FlowCredit-Model-Required: true
X-FlowCredit-Session: <session>
Content-Type: application/json
```

事件（`data: {...}\n\n`）：

| 事件 | 内容 |
|---|---|
| `thinking` | 路由说明、研究注记、模型 reasoning（有来源时带 `source`） |
| `toolStart` | `step/name/argsPreview`，工具开始执行 |
| `toolProgress` | 长工具每 2s 的 `elapsedMs`，避免 SEC 面板/回放/校准期间静默 |
| `tool` | 该轮工具结果与指纹 |
| `delta` | 模型回答的增量文本 |
| `reset` | 工具轮前的临时文本作废 |
| `done` | 最终 `result`（含 toolCalls/assessmentTask/usage/model） |

- 心跳：每 10s `: ping`。
- 取消：客户端关闭连接 → 服务端 `AbortController` 中止模型调用。
- 模型必须：`Model-Required: true` 时若 DeepSeek 未配置/失败，返回 503/502，不静默回退。
- 实测：回放入口 `thinking` → `toolStart(build_research_panel)` → 2s/4s `toolProgress` → `tool` → `replay_report` → `delta`。
- **Finch P4 注意**：P4 文档只定义同步单次 JSON，不含 SSE；`/api/v1/finch/stream` 面向自托管对话页。要在 Finch 内做实时反馈，需要 P1/P2 会话协议或平台侧流式能力。

## 11. 本地验证

```bash
cd agent && npm start                     # 8787
curl -s http://127.0.0.1:8787/finch-chat  # 人面对话框

curl -s -X POST http://127.0.0.1:8787/api/v1/finch \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: demo-1' \
  -d '{"content":[{"type":"text","text":"请评估一家 AI 推理服务商：H100 4200 小时，月收入 100000 美元，算力支出 58000 美元，回款率 96%，逾期率 2%，付费客户 168，前五大客户 36%。"}]}'
```

完整 19 字段 JSON 应得到 TAI 93.8 / CCI 929 / Grade A / decision `insufficient-evidence`（readiness `limited`）。

测试：`node --test test/finch-chat.test.js`（8 例，覆盖 schema 形状、黄金数字、非法输入、鉴权、幂等、多轮会话、schema 端点、页面可达）。
