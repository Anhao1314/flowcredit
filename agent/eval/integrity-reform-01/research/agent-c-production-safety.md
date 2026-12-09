# Agent C — 生产安全 / 权威边界独立复核

- 范围：`agent/src/harness/risk-agent.js`、`evidence-profile.js`、`operating-research-tool.js`、`unified-gateway.js`、`connectors/sec-edgar.js`；既有 `reproduce.json`、`consent-paths.json`、`operating-ledger.json`、`connector-semantics.json`、Agent B 报告。
- 方式：只读源码 + 在 `/tmp/ir01c/` 写一次性探针（`node /tmp/ir01c/probe.mjs`），直接 import 生产模块；未改核心源码、未提交 git、未联网、未调用真实模型。
- 限定状态：REPRODUCED / PARTIAL / NOT_RUN。凡不是实际执行得到的结论均标 PARTIAL 或 NOT_RUN。

## 1. 结论表：现有 P0/P1 复现是否真实、是否误判

| 编号 | 独立判定 | 关键依据（文件:行） | 对现有复现的修正 / 未覆盖路径 |
|---|---|---|---|
| P0-01 consent=false 仍调用模型 | **REPRODUCED，且比标题更严重；P0** | `risk-agent.js:413-414`（只排除 `deterministic-tools`/`deterministic-chat`）、`:454-465`（reviewAndRepair 返回模型文本）、`:574-577`（finish 无条件走 reviewAndRepair）、`:602-608`（consent 门禁只覆盖主循环）；`consent-paths.json` 两模式各 1 次 `client.chat` | 真正的调用点是 **reviewAndRepair 的修复轮**，不是 `routerRescue` 本身。触发条件：router 答案无 `assessmentFingerprint` → authority=`deterministic-router` → 进入核验 → 有 error → `model.chat`。有 fingerprint 的 control 为 0 次，说明边界是“有无 fingerprint”，不是“有无 router”。修复轮不受 `modelConsent` 约束，且结果对象仍 `modelUsed:false`。**未覆盖**：consent=false 时 `deterministicRouter` 本身被调用，生产接线指向 `routeFinchIntent` + `lookup_public_company` → SEC 网络（`server.js:1030`、`risk-tools.js:326`）；“绝不触网”硬约束在源码路径上不成立（未实际发请求，PARTIAL/NOT_RUN）。 |
| P0-02 数字存在=事实成立 | **REPRODUCED；P0** | `evidence-profile.js:329-348`（`matchingFacts` 只比数值、遍历全部 fact）、`:322-327`（±2% 相对容差）、`:341`（prompt/tool token 集合 `.has()` 直接放行）、`:209-211`（entity 只收集不绑定）、`:393-416`（period 仅在数值命中后检查）、`:315-320`（unit 只用于 fact 匹配，prompt 命中提前短路） | 缺失 5 类绑定（metric/entity/period/unit/evidence source）全部确认。新增独立反例 CE-1：工具 payload 的 `retrievedAt` 时间数字（11:59）可支撑“净利润 11 亿美元”，0 error。`types` 在 `:541` 对任何非空文本无条件加 `MODEL_INTERPRETATION`，导致确定性答案也被标“模型解释”（P1 标签错误，见 §3）。 |
| P0-03 大额金额逃逸 | **REPRODUCED；P0** | `evidence-profile.js:482-489`（claimTokens 12 位过滤、年份过滤）、`:89-95`（evidenceTokens 同过滤） | 结论成立，但 Agent B 的一个例子需修正：年份过滤是 `\b(?:19\|20)\d{2}\b`，`$2,024` 因逗号**不会**被当年份删除，numericTokens 剥逗号后得到 `2024`，会报 `UNSUPPORTED_NUMBER`。真正逃逸的是**连续** `2024`（金额）和 ≥12 位连续整数；`1234567890123.45` 因小数不被过滤而会被抓到。即“同一金额不同写法两种结局”成立，具体样例需按此表述。 |
| P0-04 计算洗白 | **REPRODUCED；P0** | `evidence-profile.js:350-365`（只收集结果）、`:340-348`（任意 token 与结果数值相等即 grounded）、`:431-462`（只校验算式闭合）、`:541`（任一正确算式全局加 COMPUTED） | 操作数来源、方法适用、输出标签/单位/期间均未校验；复现真实。 |
| P0-05 局部算式降级 | **REPRODUCED；P0** | `evidence-profile.js:496-509`（`selfContained && computedResults.length` 全局降级） | 降级与 token 是否属于算式无关；复现真实。 |
| P0-06 Schema 未入预算 + 40k 仍 ok | **REPRODUCED，但分级应为 P1（资源/成本），不是 P0** | `risk-agent.js:57-65`（`tools` 参数只在传入时计入）、`:632`、`:840`（循环内 pre-flight 未传 `tools`）、`:428`（修复轮未传 `tools`）；`:645`、`:861`（usage 只累加，不在响应后复检） | 两个独立事实均真实：①工具 schema 不进入 token/context 预算，但确实发给 provider；②单次响应可超 32k 预算并以 `ok` 返回，因为只在下一轮前检查。它影响成本/上下文可用性，不直接制造错误的权威结论；除非把成本/DoS 列为安全项，否则 P1。 |
| P1-01 save/query ID 不一致 | **REPRODUCED；P1** | `server.js:986`（保存用 `principalResearchId(principal,...)`）；`unified-gateway.js:130-133`（读取用 `researchIdFor(scopedId(principal,sessionId),...)`） | 非 legacy principal 的 history 永远读不到；但读失败是 fail-closed，不串租户。`createResearchOwnership` 已创建却在 `getHistory` 未使用，是额外未覆盖点。 |
| P1-02 SSE delta 先交付未核验金额 | **REPRODUCED；P1** | `risk-agent.js:851-857`（delta 原样 emit）、`:759-789`（finish 中 reviewAndRepair 后只 emit done，无 reset）；`:897`（只有工具轮前导文本才 reset） | 最终答案会被纠正，但 delta 已离开服务端；SSE 契约没有“最终替换/清空”事件。新增 CE-3 证明“delta 后瞬时错误→确定性降级”同样无 reset。若前端以 done.answer 替换则安全，否则未核验金额残留；本代理未找到前端消费代码（仓库无 web 目录），标 PARTIAL。 |
| P1-03 浮点/整数/逗号边界 | **REPRODUCED；P1** | `calculation.js`（`evaluateExpression` 删全部逗号、非有限值才 fail-closed）；`evidence-profile.js:144-148` 使用相对 1e-8 | 复现真实。1e-8 相对容差在 1e12 量级允许约 $10,000 绝对误差，属计算权威边界；但需要极端量级，P1（若出现万亿级金额则升级）。 |
| SEC 语义缺口 | **PARTIAL（源码确认 + 合成 fixture），且确认影响实际入口** | `sec-edgar.js:33-47`、`:200-227`；`risk-tools.js:91-127`、`:355-380` | 见 §4。连接器单测之外，`assess_public_company` 直接用这些字段算 capitalStructure/CCI cap，缺口会进入评分入口，不只是单测。 |

## 2. 独立反例（3 个新执行 + 2 个源码级）

### CE-1 工具 payload 的时间/噪声数字成为证据（REPRODUCED）
```js
verifyClaims({
  answer: "净利润为 11 亿美元。",
  prompt: "收入 100 亿美元。",
  toolCalls: [{ name: "lookup_public_company", ok: true, result: {
    facts: [{ field: "revenueUsd", value: 1e10, periodEnd: "2024-09-30", form: "10-Q" }],
    sources: [{ retrievedAt: "2026-12-09T11:59:00.790Z" }]
  }}]
});
```
结果：`errors=0`，`findings=[]`，`types=[USER_PROVIDED, PUBLIC_DOCUMENTED, MODEL_INTERPRETATION]`，答案原文保留。`retrievedAt` 被证据索引拆出 `11`/`59`/`00`/`790`，其中 `11` 直接支撑“净利润 11 亿”。这证明 P0-02 不只发生在 prompt 数字，也发生在**任意工具 payload 的非经济字段**（时间戳、字节数、哈希中的数字、候选计数）。

### CE-2 stream 无流式能力时降级丢失 principal（REPRODUCED）
调用 `askRiskStream({principal:"alice", modelConsent:true})`，client 只有 `chat` 无 `chatStream`；`risk-agent.js:819-823` 转调 `askRisk({...})` 时**未传 principal**。探针结果：`routerPrincipals=["legacy-single-tenant"]`（期望 alice），最终答案 `modelUsed:true`。影响：multi-tenant 下 stream 降级路径的 router/台账/研究身份退回 legacy；`sessionId` 仍是 scoped，未直接造成跨租户读取，但 principal 语义已错，属 P1（与 P0-07 组合时需复核）。

### CE-3 delta 后瞬时错误→确定性降级，无 reset（REPRODUCED）
`chatStream` 先 `onDelta("净利润是 98765 美元。")` 再抛 `ECONNRESET`。事件序列：`thinking, delta, thinking, done`；delta 含 `98765`，done.answer=`确定性答案：净利润 50 美元。`，`harnessStatus:"unavailable"`，**无 `reset`**。前端若把 delta 追加渲染，会把未核验的 98765 与 50 同时展示；这与 P1-02 是同一契约缺口，但触发路径是“重试/恢复”，不是“final 纠正”。

### CE-4 经营台账跨主体/跨期间复用（entity REPRODUCED；period 变体 NOT_RUN）
`operating-ledger.json` 已用真实 tool + 真实 validator 复现：Company-A 的台账在第二问以 Company-B/q2 提交仍 `ok`，`executions[1].company=Company-B`。源码原因：`operating-research-tool.js:152-167` 中 `reusedLedger=true` 时**完全跳过** company/period/question 同对象校验。独立推出的 period 变体（同一 company，把 2026-09-30 台账改标为 2025-12-31）走同一分支，应同样通过；未执行，标 **NOT_RUN**。这是“确定性经营研究对错误主体/期间产出权威结果”，建议 P0（权威归属），详见 §3。

### CE-5 预算与修复轮边界（源码级，NOT_RUN 组合执行）
`reviewAndRepair` 的模型调用发生在 `MAX_STEPS_RISK` 循环之外，不计入 `steps`、`MAX_TOOL_CALLS_RISK`、`workUnits`，只在 `budgetViolation(messages, usage, {reservedOutputTokens:800})` 做一次 token 估算，且未传 `tools`。因此“4 步工具轮 + 1 次修复轮”实际是 5 次模型请求；schema 仍不计入。现有 P0-06 只覆盖主循环，未覆盖修复轮。标 NOT_RUN（未构造组合脚本）。

## 3. 风险分级（P0=安全/权威；P1=一致性/可用性）

### P0
1. **P0-01 consent 绕过（最优先）**：consent=false 时用户 prompt 与答案仍被发送给模型，模型文本可进入最终答案，而 `modelUsed:false`、审计只把修复记在 `repair`。这是隐私/同意边界与权威归属同时破坏。触发面：任何 `deterministic-router` 且无 fingerprint、核验有 error 的答案；生产 `routeFinchIntent` 的公开公司路径现实存在。ask 与 stream 都命中。
2. **P0-02 证据身份不绑定**：metric/entity/period/unit/source 全不绑定，且 ±2% 容差；CE-1 进一步证明工具 payload 的时间戳数字可支撑无关指标。这是“证据核验”的整体假阴性，优先级仅次于 consent。
3. **P0-03 大额/格式化金额逃逸**：≥12 位连续整数与裸年份金额不核验；同一金额加逗号则被抓。真实披露中大额金额常见，漏报直接产生未核实权威数字。
4. **P0-04/P0-05 计算洗白与全局降级**：任意自洽算式可给无来源操作数背书，并让全答案未支撑数字从 error 降为 warning、保留原文；这是“计算”对“证据”的越权。
5. **P0-07 经营台账主体/期间错绑**（新增，entity 已复现）：已提交给 Company-A 的台账可被模型改标为 Company-B/q2，工具仍执行并返回权威经营研究；违反该工具自己的硬约束 #4。期间变体 NOT_RUN，但同一代码分支。
6. **SEC 现金/债务/利息口径（入口级）**：`cashUsd` 回退到含受限现金，`debtUsd` 回退到单张票据/仅非流动/含应计利息，`interestExpenseUsd` 回退到净利息收支；这些字段被 `assess_public_company` 直接用于 capitalStructure/CCI cap（`risk-tools.js:355-375`），不是仅连接器展示问题。口径错误会让杠杆/覆盖方向性错误。建议 P0；至少必须显式标注 scope 或 missing。

### P1
1. **P0-06 预算**：schema 未计入 + 响应后不复检，属成本/上下文可用性；不直接制造错误结论。
2. **P1-01 历史 ID 不一致**：非 legacy 读不到自己的研究记录，fail-closed。
3. **P1-02/P1-03/CE-3 SSE 契约**：delta 未核验、无 reset、重试后残留；最终答案可被纠正，属展示层/一致性。若前端不消费 done.answer，则升级为权威问题，需前端核实。
4. **CE-2 stream 降级丢 principal**：principal 语义退回 legacy，sessionId 仍 scoped，未直接串租户。
5. **标签错误**：`evidence-profile.js:541` 无条件加 `MODEL_INTERPRETATION`；`reviewAndRepair` 对无错误的 deterministic-router 答案也追加“模型解释”边界。不会造成错误数字，但会误导权威来源。
6. **toolHasEvidence/substantive 空载荷**：`result.overview`/`concept` 空对象为 truthy，`draft:{}` 也被 `substantive` 接受并归为 TOOL_OBSERVED，可抑制 `EXTERNAL_EVIDENCE_MISSING` 与 `unverifiedExternalFact`；属证据标签宽松，建议 P1（若与拒答门槛组合则复核为 P0）。
7. **修复轮接受条件过宽**：只比较 error 数与占位符数，不检查是否保留原有已支撑分析/引用；模型可删掉正确内容只要 error 下降即被接受（NOT_RUN）。
8. **SEC 其余口径**：收入含税/净额/ASC606、equity 含 NCI、cost 的 D&A 边界、netIncome 仅母公司、OCF/R&D/SBC scope、仅 USD、过渡期/半年报被丢弃；这些是 P1（可显式缺失或加 scope 标签解决），但需要在答案中暴露，不能静默。

## 4. 生产数据语义缺口是否影响实际研究入口

**是，已确认进入入口，不只是连接器单测。**

1. `lookup_public_company` 的模型参数只有 `query`（`risk-tools.js:330`），没有 period；连接器固定返回最近 4 期。`publicDraftFromLookup` 用 `latestFact` 取**最新** revenue，再用同一 `periodEnd+form` 取 debt/cash/interest/operating/equity，并按月折算（`risk-tools.js:91-127`）。用户问“2022 年收入”时，工具只能给最新期；答案是否声明 basis 取决于模型/渲染，核验层只有在“数字命中 fact 且答案出现年份/Q”时才查 `PERIOD_MISMATCH`（`evidence-profile.js:393-416`），答案省略年份即静默。
2. `assess_public_company` 把上述 draft 直接送入 `computeCapitalStructure`，用回退后的 debt/cash/interest 计算分数与 CCI cap（`risk-tools.js:355-375`）。受限现金当现金、单张票据当总债务、净利息当利息费用都会改变杠杆与覆盖，且返回的 label 仍是通用 `Debt (carrying amount)`/`Cash & equivalents`/`Interest expense`，消费方无法区分口径。这是入口级权威风险。
3. `study_business_question` 的台账复用路径跳过公司/期间/问题绑定（CE-4），生产入口是 `server.js:983-995` 的 `runAgentBusinessResearch`；同一 principal+session 下模型可把旧台账用于新主体，返回权威经营研究。
4. `getHistory` 的 ID 计算与保存不一致（P1-01），直接导致非 legacy 的 gateway history 入口读不到记录；`researchOwnership` 未参与读取，属未完成接线。
5. consent=false 时生产 `deterministicRouter` 指向 `routeFinchIntent` + 真实 `riskTools`（`server.js:1030-1037`），其中 `lookup_public_company` 会调用 SEC（`risk-tools.js:326-345`）。因此“consent=false 绝不触网”在源码路径上不成立；实际网络请求未执行（离线），标 PARTIAL/NOT_RUN。

## 5. 最小验证清单（GPT-6.2 接管前必须确认的 5 项，不改代码）

| # | 必须确认 | 通过标准 | 当前状态 |
|---|---|---|---|
| 1 | **consent 不变式**：ask / stream / gateway / finch stream / 降级 / router rescue / 修复轮，在 `modelConsent!==true` 时模型 transport 调用次数为 0 | mock `chat`/`chatStream` 计数为 0；含 router 有/无 fingerprint、核验 0/1 error、stream 有/无 streaming 能力四象限 | **FAIL**（P0-01：ask/stream 各 1 次；CE-2 另有 principal 丢失） |
| 2 | **证据身份绑定**：metric、entity、period、unit、source 五类替换必须报 error；工具 payload 的非经济数字不得成为证据 | 表驱动 `verifyClaims`：指标替换、B 公司借用 A 事实、省略年份、币种/量级替换、时间戳数字、≥12 位金额、逗号/小数变体、`Q1`、accession ID 全部按预期 redact/报错；边界类型与实际来源一致 | **FAIL**（P0-02/03/04/05；CE-1 0 error） |
| 3 | **流式最终性**：delta→final 纠正、delta→瞬时错误→降级、delta→工具轮→final，三种路径都必须有可重建的“最终替换”契约 | 事件序列含明确 reset/replace，或文档规定客户端只能用 `done.result.answer`；渲染结果不含任何未核验金额；重试不产生重复/残留 | **FAIL**（P1-02、CE-3：无 reset；前端消费未核实） |
| 4 | **principal 隔离与台账归属**：ask/stream/gateway/history/ledger 全链路 principal 一致；保存的研究 ID 可被同一 principal 读回；台账不可跨主体/期间复用 | alice/bob 双 principal 测试：history 往返一致；stream 降级 router 收到 alice；Company-A 台账以 Company-B 或新 period 提交必须拒绝；legacy 不得被静默使用 | **FAIL**（P1-01、CE-2、CE-4 entity；period 变体 NOT_RUN） |
| 5 | **公共数据期间/口径绑定**：`lookup_public_company`/`assess_public_company`/经营研究必须按请求的 company+period 取数；回退概念必须显式标 scope 或返回 missing | 两期两概念 fixture：请求旧期不得返回最新期；cash 受限回退、debt 单票据/仅非流动、interest 净额回退必须带 scope 标签或被拒；capitalStructure 输入可追溯到明确 concept/period | **FAIL/PARTIAL**（源码确认；connector-semantics 合成 fixture 已显示回退；未跑真实 SEC） |

补充（不占 5 项，但建议同批）：预算应在**响应后**复检，并把 `tools` 计入 pre-flight；修复轮应计入步骤/工具预算。

## 6. 未做什么

- 未修改任何核心源码、未提交 git、未写除本文件外的仓库文件；探针仅在 `/tmp/ir01c/probe.mjs`。
- 未联网调用真实 SEC EDGAR；SEC 结论为源码逐行 + 既有 `connector-semantics.json` 合成 fixture 交叉确认，标 PARTIAL。
- 未启动 HTTP 服务或浏览器验证 SSE 前端消费；仓库无 web 目录，P1-02/CE-3 的前端影响标 PARTIAL。
- 未执行经营台账的 **period 变体**（仅 entity 变体已有真实工具复现），标 NOT_RUN。
- 未执行 CE-5 的“4 步工具轮 + 修复轮”组合预算测试；仅源码确认修复轮不在步骤/工具计数内，标 NOT_RUN。
- 未验证 `routeFinchIntent` 在 consent=false 时是否实际发出 SEC 网络请求（只确认生产接线存在该路径），标 NOT_RUN。
- 未评估 `risk-tools.js` 之外的 quant/research 消费方、未评估 HKEX/其他连接器、未给出修复方案。
