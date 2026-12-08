# Chat Reply Policy — first contact, capability, and explicit help

**版本**：2026-12-07 · **作用域**：`/api/v1/chat`、`/api/v1/finch`、`/chat`、`/finch-chat`
**实现**：`agent/src/chat-pipeline.js`（`isExplicitHelpRequest` / `isCapabilityQuestion` / `smallTalkKind` / `buildChatGuidance`）

## 问题

旧实现把所有寒暄和“你能做什么”都归入 `isHelpIntent`，直接返回 1,705 字符的完整模板（含 19 字段 JSON 示例）。用户说“你好”时，回复长度与问题不匹配。

## 分层规则

回复长度跟随问题意图，不跟随输入长度：

| 输入类型 | 判定 | `status` | 长度（实测） | 内容 |
|---|---|---|---|---|
| 寒暄：`你好` / `hi` / `在吗` | `smallTalkKind = greeting` | `small-talk` | 102 / 209 字符 | 一句身份 + 一句 CTA + 一个数字例子 |
| 感谢：`谢谢` / `thanks` | `smallTalkKind = thanks` | `small-talk` | 30 字符 | 一句收尾 + 会话续传提示 |
| 身份：`你是谁` | `smallTalkKind = identity` | `small-talk` | 69 字符 | 身份 + 权威边界 |
| 能力：`你能做什么` / `怎么用` | `isCapabilityQuestion` | `help` | 127 字符 | 三件事 + 指向 `help` |
| 明确要模板：`help` / `R 和 C 怎么给` / `字段怎么填` / `模板` | `isExplicitHelpRequest` | `help` | 1,705（中文）/ 2,116（英文） | 完整 JSON 示例 + 19 字段 + R/C 口径 + 边界 |
| 带数据的业务描述 | 解析出字段或命中 AI/GPU 上下文 | `assessed` / `insufficient-evidence` | 报告长度 | 走确定性评估，不返回模板 |
| 越界业务 | `looksOutOfScope` | `unsupported-scope` | 约 200 字符 | 明确拒绝 + 引导 |
| 模糊业务问题（<20 字、无数字） | 含 `风险/公司/评估/看看` | `help` | 完整模板 | 缺少数据时给字段清单 |
| 其他短语气词 | 无业务词 | `small-talk` | 102 字符 | 短问候 |

判定顺序固定为：**明确 help → 能力 → 寒暄 → 越界 → 模糊业务 → 评估**。带数据的消息永远不会被寒暄规则吞掉，因为 `smallTalkKind` 只匹配整句。

## 上下文

`/api/v1/finch` 的上下文保存**评估草稿 + 最近查询的公开公司**，不保存聊天正文：

- 会话键：`X-FlowCredit-Session` header（1–80 字符）；`/api/v1/chat` 用 body 里的 `sessionId`。
- TTL 30 分钟；同一会话后续轮次的字段合并进草稿；scope 字段（label/periodStart/periodEnd）变化时不继承旧草稿。
- 公开公司上下文：成功查询 `CoreWeave` 后，同一 session 的“那它的现金呢？”会沿用 CoreWeave，并按指标过滤 SEC facts；不会退回寒暄。上下文只存公司名/代码，不存财务数字。
- 展示层使用合并后的草稿，所以“那它的回款呢？”会重新展示上一轮给的 92%，而不是退回寒暄。
- 草稿本质仍是“本轮/历轮用户申报值”，不因为它们被记住就升级证据等级。

**Finch P4 注意**：P4 的请求体是 composer 形状，不能放 `sessionId`；自定义 header 是否被 Finch 转发，文档没有承诺。当前多轮只在本地 `/finch-chat` 页面和显式带 header 的调用里验证通过；真实 Finch P4 调用可能仍是单轮。P1（`finch_v2`/`agenton_v0`）才有 `conversation_id`/`turn_id`。

## 确定性意图路由（2026-12-07 新增）

`/api/v1/finch` 在 chat guidance 之前先走 `agent/src/finch-intents.js` 的确定性路由；命中即调用已有工具/研究服务，不调用模型。未命中才回退到上面的分层回复。

| 意图 | 触发示例 | 路由 | 输出 |
|---|---|---|---|
| `public-financials` | `帮我查一下 CoreWeave 的收入` | `lookup_public_company`（SEC EDGAR XBRL） | `status=tool-result`、`tool=lookup_public_company`、申报事实清单 |
| `what-if` | `如果回款率降到 85% 会怎样？` | 当前会话草稿 + `what_if` 纯函数重算 | `tool=what_if`、baseline → after、ΔCCI/ΔTAI |
| `replay` | `回放一下历史表现` | `buildPanel(periods=8)` + `replay_report` | `tool=replay_report`、覆盖/召回/误报率/标签口径 |
| `calibration` | `校准一下评分和结果` | `buildPanel(periods=24)` + `calibration_report` | `tool=calibration_report`、基准率/CI/Brier/LOO/walk-forward |
| `predictions` | `我们写的预测判分了吗` | `check_predictions` | `tool=check_predictions`、PASS/FAIL/PENDING/不可验证 |
| `commitments` | `CoreWeave 承诺了多少算力` | `fetch_public_commitments` | `tool=fetch_public_commitments`、总承诺/12个月/流动性/覆盖度 |
| `knowledge` | `算力是什么` / `物理链是什么` | `query_compute_knowledge` | `tool=query_compute_knowledge`、概念/链/接缝/总览 |
| `research` | `跑一下 IC 分析` | `buildPanel(8)` + `factor_report` | `tool=factor_report`、IC/ICIR/t 值/标签口径 |
| `scoring-model` | `拟合一个评分模型` | `buildPanel(8)` + `build_scoring_model` | `tool=build_scoring_model`、权重/方向/walk-forward；research-draft |

**公司发现前置（2026-12-08）**：prompt 有公司名/代码 + `评估/信用风险/偿债/杠杆/风险`，且经营字段少于 3 个时，先调 `assess_public_company`，把 SEC facts 转成 partial draft；回答分为“已自动查到”和“仍缺 ≤3 项经营数据”。partial draft 写回当前 session，后续追问/补数据自动复用；公开查询失败且用户已有经营字段时，回退正常评估路径。

约束：

- `public-financials` 必须能抽出公司名/代码，或 prompt 明确出现 `公开/财报/SEC/10-Q/上市公司` 等词；否则不路由（避免把“还缺哪些数据？”误判成公开公司查询）。
- `what-if` 必须有当前会话草稿；没有草稿时回答“先给本期经营数据”，不编造 baseline。
- `replay`/`calibration`/`research`/`scoring-model` 会联网构建面板，可能耗时；服务端给研究路由 120s 预算，超时如实返回，不返回编造统计量。
- 所有工具结果只读：不写回评估草稿、不改权威字段。

## 意图边界

- `/api/v1/finch` 在确定性路由未命中时只有**粗分类**：寒暄、能力、显式 help、越界、评估、what-if 拒绝。
- 完整 8 确定性 + 8 语义意图路由在 `/api/v1/agent/ask`（`risk-intents.js`）；`/api/v1/finch` 现在接入了 `public-financials` / `what-if` / `replay` / `calibration` / `predictions` / `commitments` / `knowledge` / `research` / `scoring-model` 九条确定性路由，外加 `company-assessment` 公司发现前置（不改意图标签）。
- 仍未接：`csv` / `evidence-pack` / 通用 `facts` 这些需要多步状态或文件输入的意图；它们仍走 chat guidance 或 agent 模式。

## 不做什么

1. **不用模型改写这些回复**：`/api/v1/finch` 与 `/api/v1/chat` 的 guidance 是确定性字符串；模型不可用时行为不变。
2. **不在寒暄里塞模板**：用户没要字段清单时，不返回 19 字段 JSON。
3. **不因为“你好”触发评估**：`status` 为 `small-talk`，`assessment=null`，`missingInputs=[]`。
4. **不改 session 语义**：多轮草稿仍由 `X-FlowCredit-Session`（Finch）或 `sessionId`（`/api/v1/chat`）携带；寒暄不会清空草稿。
5. **不改变 52 例意图评测**：`isHelpIntent` 保留原语义供 `risk-intents.js` 使用；新的分层只作用于回复选择。

## 语言

回复语言跟随输入：含任意中文字符 → 中文；纯英文 → 英文。`help` 是英文词，返回英文模板；`帮助` 返回中文模板。

## 回归测试

- `agent/test/chat-api.test.js`：寒暄短回复、能力三件事、显式 `帮助` 仍返回完整模板、模糊业务问题仍返回模板。
- `agent/test/finch-chat.test.js`：composer 形状、黄金数字、非法输入、鉴权、幂等、多轮会话、schema 端点、页面可达。
- 2026-12-07 实测：365 agent tests 全绿；52 例意图评测 52/52。
- `/finch-chat` 页面固定走 DeepSeek（`X-FlowCredit-Model-Consent/Required: true`）；模型不可用时返回错误，不回退确定性。API 客户端不带头时仍走确定性。