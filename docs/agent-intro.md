# FlowCredit Risk Agent · Agent 简介

> **一句话**：AI 负责想，机器负责算，人负责批，全程录像。
> Make AI Economics Verifiable —— 让 AI 经营经济从"讲故事"变成"可核验的风险评估"。

**版本**：risk-agent/v0.1.0 · 引擎 flowcredit.risk_result/v0.2.1 · intake flowcredit.intake/v0.3.1
**形态**：有界工具循环 agent（agent 形态）+ 确定性裁决内核（确定性灵魂）
**上架**：Finch — Business Risk Intelligence（Direct API / A2A）

---

## 1. 这是一个什么样的 agent

市面上 agent 大致四类，我们刻意站在一个特别的位置：

| 类型 | 是我们吗 |
| --- | --- |
| 自主行动型（自己规划、自己改状态） | ❌ LLM 只编排与解释，永不写权威字段 |
| 交易执行型（EMS/OMS、下单） | ❌ 架构级禁令：agent 不持有任何下单工具 |
| 知识问答型（RAG 聊天） | ❌ 数字只能来自确定性工具，不来自模型或检索 |
| **门禁裁决型（gated adjudication）** | ✅ **是** |

**核心机制**：LLM 收集事实、选择工具、解释结果；所有数字（TAI / CCI / Risk Grade / decision）由确定性引擎 `computeRiskV021` 唯一产出；每一条回答都带指纹引用（`assessmentFingerprint` / `inputFingerprint`），可反查、可审计；模型失败/超步/未授权时优雅降级为同一条确定性管线，绝不编造。

**代码分层**：

| 层 | 位置 | 职责 |
|---|---|---|
| LLM 层 | `agent/src/llm/` | DeepSeek client、`SYSTEM_PROMPT_RISK`、工具调用协议、stream/usage/truncation、评估注记 brain；不执行工具、不写会话/审计 |
| Harness 层 | `agent/src/harness/risk-agent.js` | 有界循环、consent 门禁、22 工具调度、会话、审计、credit case 策略、SSE 投影 |
| 确定性内核 | `agent/src/risk-core-v021.js`、`risk-tools.js` | TAI/CCI/等级/指纹与全部工具结果；模型不可覆盖 |

`agent/src/risk-assistant.js` 是兼容 facade，保留原导出。

## 2. 它能做什么（22 个确定性工具）

| 工具 | 能力 |
| --- | --- |
| `assess_prompt` | 一步完成"抽取 → grounding → 评估"：JSON 或自然语言直接给结论（首选入口） |
| `assess_draft` | 对结构化 draft 做权威评估 |
| `what_if` | 敏感性分析：改一个数字重跑引擎，输出 baseline → after 与 Δ（如 回款率 96%→90%，CCI 929→914） |
| `validate_draft` | 只校验不打分：精确列出缺什么 |
| `extract_from_text` | 白名单抽取（中英文、JSON、倒装、单位换算）+ 原文 grounding 围栏 |
| `import_csv` | 月度 CSV → 完整 draft + sha256 证据认证 |
| `attach_evidence` | 证据包（`evidence-pack/v0.1` JSON）→ sha256 摘要 + documented 级证据记录；只对**与申报一致**的白名单字段附加证据，不一致字段 fail-closed（不覆盖申报值）；上传文件永远不等于独立验证 |
| `lookup_public_company` | 自己去 SEC EDGAR 取上市公司公开财务（收入/毛利/经营利润/净利/现金/债务，带表单、申报日、来源哈希；不取 token/回款/客户集中度） |
| `assess_public_company` | 公开数据 → 资本结构叠加：用申报的收入/成本/债务/现金/利息算 solvency 与 CCI 上限，并列出做完整评级仍缺的经营字段 |
| `fetch_public_commitments` | 读最新 10-K/10-Q/S-1/424B4 全文，用冻结正则抽取**算力/租赁承诺**（总额、未来 12 个月）与流动性总额——XBRL 没有的表外数据；每项带原文句子片段供人工核对，documented 级（弱于 XBRL 事实），抽不到 = null 绝不编数；保守承诺覆盖度 = 流动性 ÷ 12 个月承诺 |
| `build_research_panel` | 自行抓取上市算力运营商 SEC 申报与日线价格，构建 point-in-time 季度面板（periodEnd + 申报日、市值/Merton DD、前瞻 90d 代理标签），供因子研究/校准；不改权威评分 |
| `factor_report` | 面板的因子覆盖率与描述统计；标签状态如实标注（显式/`proxy-market` 代理/`unavailable`），有标签时报每期 Rank IC/ICIR/t 值 + **多重检验校正块**（Bonferroni × IC 相关性调整的有效家族大小——显著必须过校正），并以 Merton DD 为结构基准（看增量 IC，不当已验证 alpha） |
| `build_scoring_model` | 面板 → 评分模型草案：截面稳健 z + 收缩权重（方向取样本内 IC 符号、幅度向等权收缩，λ=IC 可用期/(期+K)）+ 因子相关矩阵 + walk-forward 样本外对照 DD；仅研究工件，不接入引擎，采纳需人工评审与版本升级 |
| `replay_report` | 历史回放：把冻结的 distress 闸门逐观测（PIT，filed 对齐）跑在面板上，与前瞻 90d 市场代理标签对照 → 混淆矩阵、召回/误报率/精确率、逐公司领先期；标签是市场代理而非信用事件，样本小无显著性声明，规则冻结不可调参 |
| `check_predictions` | 预测裁判：用最新 PIT 数据给冻结的预测账本记分（pass/fail/pending/unverifiable），每条带 periodEnd/filed 证据与判定指纹；FAIL 是永久记录，绝不改写；不可验证 ≠ 通过 |
| `verify_credit_events` | 事件核实流水线（机器提议、人工批准）：扫描公司 8-K 窗口，抓取原文并确定性识别破产/交易所合规通知/重组披露（Item 1.03/3.01、RSA/债转股关键词），提取事件日期与原文片段；候选带出处（accession + sha256）但只是**提案**——入库需人工评审，绝不自动写入标签文件 |
| `query_governance_events` | 治理/关键人事件 overlay：查 8-K Item 5.02 的 CEO/CFO/董事离任、任命、复任，返回日期/人物/角色/申报出处；**不是信用事件标签**，不参与 TAI/CCI、校准或回放，也不做股价预测 |
| `calibration_report` | 校准表：按 cap 分桶给出桶内事件率 + Wilson 95% CI、基准率（含 CI）、样本内 Brier + Murphy 分解 + leave-one-out、chronological walk-forward（正例不足时明确 `insufficient positives`，不作证据）、严格 vs 广义标签敏感性；桶率是样本统计**不是拟合违约概率**；空桶显示"样本不足"；不输出 PD |
| `query_hkex_filings` | 港交所披露易连接器（非美股目标）：按名称发现港股代码（MiniMax → MINIMAX-W 00100）、列公告清单（日期+PDF 链接+sha256 下载）、标题事件筛查（冻结关键词表：業績/盈警/退市/重組）；PDF 数字提取未接线 |
| `search_filing_texts` | EDGAR 全文搜索（死公司/退市公司的 CIK 发现入口）：按短语检索全部备案人的申报（含已退市公司），返回 CIK/名称/代码/accession——发现 ≠ 事件，候选流入事件核实流水线 |
| `query_compute_knowledge` | 知识图谱查询（确定性）：按概念/链/接缝检索算力领域底图——定义、出处事实、关联边、前中后接缝风险；图谱是领域底图而非评估输入 |
| `preset_draft` | 合成示例草稿（healthy / watch / sybil） |

**冻结工作流（2026-12-08）**：工具之上新增 `agent/src/workflows/` 注册表，把常用组合包装成 6 条可复用工作流：`company-quick-assessment`（先查 SEC，再只问剩余字段）、`public-company-deep-dive`（财务 + 承诺 + 治理）、`full-credit-assessment`（完整经营数据评估）、`quant-research`（面板 → 因子诊断/代理 DD 伴随 → 评分草案 → 回放 → 校准）、`prediction-referee`（预测账本判分）、`data-health`（覆盖/DD/价格失败检查）。`GET /api/v1/workflows` 列出目录，`POST /api/v1/workflows/:id`（Bearer）执行；对话框「能力」菜单与自然语言路由都调用同一套工作流。详见 [`docs/workflows.md`](workflows.md)。

**配套能力**：
- **治理/关键人事件 overlay（可选）**：`agent/research/governance-events.json`（`FC_GOVERNANCE_EVENTS_FILE` 覆盖）登记人工核实的 8-K Item 5.02 事件；只作为治理风险提示，与信用事件标签分开统计，不参与校准/回放/评分。无出处不入库；空结果 = 未登记，不表示没有发生。
- **显式信用事件标签库**（可选）：`agent/research/credit-events.json`（`FC_CREDIT_EVENTS_FILE` 覆盖）登记经核实的信用事件（破产/重组/实际退市/违约/困境出售）与交易所合规通知（`listing-deficiency`），每条**必须带申报出处**（如 8-K accession）；filed 对齐前瞻 365 天窗口自动映射为观测标签，优先于市场代理标签用于因子 IC 与回放——修正"股权变彩票"导致的价格代理标签失真（CORZ 破产季代理标签漏报的教训）。无证据的事件不入库。**双标签**：`labelCreditEvent` 只计严格信用事件；`labelDistressEvent` 额外包含交易所合规通知。校准/回放使用严格标签，通知类事件不冒充信用事件正例。
- **引导补证**：评估后按优先级生成「下一步补充（最多 3 项）」，每项带可照抄示例；用户按格式回答即触发会话草稿合并重评（parser v0.4：label/HHI/关联方抽取 + 多期窗口自动取最近月为主评分窗）

- **思考链可见**：对话区内联展示 agent 的路由说明（确定性、永远有）与模型 reasoning_content（有则透传）；折叠持久化，标注"模型注记，非权威"——agent 不是黑盒
- **资本结构（可选）**：提供总债务 / 现金及等价物 / 利息支出后启用 solvency 叠加层（净债务÷年化收入、EBIT 利息覆盖、现金÷债务），以 CCI 上限 `600 + 4×solvency` 生效；另有 distress 闸门（EBIT 覆盖<1 / 经营利润率<−50% / 现金跑道<6 月 / 负权益）只压不抬；不提供资本字段时结果与 v0.2.1 逐字节一致（指纹不变）
- **有界循环**：单问最多 4 步工具轮、重试预算 1——代码强制，与模型协商无关
- **会话记忆**：`sessionId` 30 分钟草稿续传 + 最近 4 轮对话（只存问答文本，绝不存工具结果——防止陈旧数字被复述）
- **双语言**：中文/英文随输入切换（含拒绝与报错）
- **意图门**：问候/能力询问返回帮助与模板；非 AI 推理业务明确拒绝并给指引；错误字段返回可读的 `invalid-input`
- **产物卡片**：回答内嵌 裁决结果 / 敏感性分析 / 缺失清单 / 字段抽取 卡片，数字与指纹一一对应

## 3. 它不会做什么（边界即产品）

- **不产出** PD、预期损失、信用额度、批准结论——引擎不生成，agent 不编造
- **不做交易**：没有任何下单/执行工具（架构级禁令，测试锁定）
- **不编数据**：缺失字段如实列出，绝不插值、估算或补全
- **不越范围**：只评估 AI 推理 / GPU 算力运营商；其他业务明确告知不支持
- **不假装修验证**：证据包连接器只到 documented 级（上传文件 + sha256 摘要）；没有 rest_pull / third_party 独立连接器时，`basis` 恒为 `declared_only`，`decision = insufficient-evidence` 是诚实结论而非缺陷

## 4. 输入长什么样（data contract）

**19 字段白名单**（支持 JSON 精确键 / 中英自然语言）：
`taskType, gpuModel, gpuHours, revenueUsd, computeSpendUsd, repaymentRatePct, overdue30Pct, payingCustomers, top5ConcentrationPct, inputTokensM, outputTokensM, validRatePct, periodStart, periodEnd, operatingHistoryDays, dataCoveragePct, monthlySeries, R, C`

主评分窗口：一个自然月或 27–31 天滚动窗口。完整字段清单、文本/JSON 模板与 R/C 定义见 [`docs/public-api-v1.md`](./public-api-v1.md)。

**证据包（可选，documented 级）**：

```json
{
  "version": "evidence-pack/v0.1",
  "asOf": "2026-08-31T00:00:00Z",
  "sourceDomain": "billing",
  "coveragePct": 98,
  "fields": { "repaymentRatePct": 96, "overdue30Pct": 2, "payingCustomers": 168 }
}
```

字段值必须与草稿申报值一致才会被附加证据；不一致字段原样退回申报值并列入 `mismatched`；白名单外字段进入 `ignored`。

## 5. 端点

| 端点 | 用途 |
| --- | --- |
| `POST /api/v1/agent/ask` / `/ask/stream` | agent 工具循环（JSON + SSE），Bearer 保护 |
| `POST /api/v1/chat` | 纯确定性对话（无模型调用，行为恒定） |
| `POST /api/v1/assess` | 结构化 draft 直评（Finch 兼容 `{prompt}`） |
| `GET /api/v1/schema` | 输入/输出 JSON Schema |
| `GET /health` `/ready` | 健康与就绪 |

`modelConsent=false`（默认）时 agent 端点与 `/api/v1/chat` 逐字同答——LLM 编排是增强，不是依赖。

## 6. 真实对话示例（实测）

**用户**（完整 JSON，19 字段）→
agent 1 步调用 `assess_prompt` → 卡片：**TAI 93.8 · CCI 929 · Grade A · Decision insufficient-evidence** + 指纹；回答含月度序列与 Token 口径对账（80 = 64+16）。

**用户**：如果回款率降到 90%，结果会怎么变？ →
agent 调 `what_if` → 卡片：**CCI 929 → 914 · ΔCCI −15 · Grade A→A**；解释"回款率只影响 CCI，结论未被推翻（证据主导）"，并主动提供其他情景参数。

## 7. 质量与治理

- **测试**：agent 395 / quant 164，全绿；离线评估 68/68 字段、18/18 用例
- **Prompt 探针**：7 场景实测 0 失败（步数 10→7、注入拒绝 0 伪造数字）——`npm run prompt-probe`
- **审计**：每次回答落一条仅元数据 JSONL（问题/回答只存哈希，`~/.flowcredit-agent/`）
- **模型失败降级**、**consent 门禁**、**封闭工具注册表**均有测试锁定

## 8. 当前诚实边界

1. `decision` 需要**字段级证据**才能离开 `insufficient-evidence`——聊天没有证据，这是设计而非缺陷；证据连接器在路线图上
2. 口径为**申报/自报**；`independently_verified` 需要连接器 attestation（CSV 已达 documented 级）
3. 只覆盖 **AI 推理 / GPU 算力**运营商；其他业务暂不支持
4. 全部验证基于**合成 fixtures + 离线评估**；线上真机验证待部署完成

## 9. 姊妹 agent（同一灵魂，不同战场）

**量化研究 agent**（quant console）：LLM 批量提案 → 确定性回测 + DSR 防作弊裁决（有效试验数校正）→ 人工晋升签字。研究记忆 CoALA 全栈（journal/knowledge/working/procedural）、paper 交易控制面（每单人工批准）、Binance testnet 适配、MCP server。北极星：让 AI 帮你大量找策略，但最后被采纳的那一个，是固定公式算出来的、AI 骗不了它、人亲自签过字、事后能查账的。
