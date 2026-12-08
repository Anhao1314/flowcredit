# FlowCredit · REFORM 02C Intelligence Liberation Report

**日期**：2026-12-09  
**基线**：`dcee707`（改革前）→ `0d6d951`（02B 改革后）→ `ac7d60c`（02C 数字证据修复）  
**原则**：Less machinery. More intelligence. Verifiable outcomes.  
**证据边界**：本机 `fcode-qwen3-4b-16k:latest`（Ollama，temperature 0），`REAL_MODEL_LOCAL`；B 为 `OFFLINE_DETERMINISTIC`。无付费模型、无部署、无远端推送、无 Finch 上架变更。

---

## 0. 一句话结论

**在当前本机 4B 模型与五道自包含经济题上，完整 Harness（C）没有放大智能，反而把模型本来可用的分析全部替换成拒答/补资料模板；最小 Harness（M）与纯模型（A）保留了分析能力，但没有证据约束。**

因此：

- **MODEL_AMPLIFICATION = FAIL**
- **HARNESS_NECESSITY = FAIL**（针对当前 LLM Harness；确定性风险引擎另论）
- **CLAIM_GROUNDING = FAIL**（仍是“调用级存在性”，不是“结论级支持”）
- **CONTEXT_EFFICIENCY = FAIL**（C 的 token 是 M 的 4.6 倍、A 的 10.1 倍，质量更差）

这不是“模型太弱所以 Harness 没用”的单一解释。C 的五次失败都可以定位到**确定性的投递/路由分支**，而不是模型推理失败：A1、D1 被 `what-if` 分支拦截；B1、C2、F2 被 `requiresToolEvidence` 拦截。模型实际生成了内容（C 的 completion token 为 208–1,109），但最终回答被替换。

这不是说拒答没有价值。对外部事实，C 的 fail-closed 是底线；问题是它把**题目已给全部输入的自包含题**也当成了“需要外部证据的事实题”。

---

## 1. 判定表

| 维度 | 判定 | 关键证据 | 说明 |
|---|---|---|---|
| MODEL_AMPLIFICATION | **FAIL** | C：0 题可用；A/M：2 题完整正确 + 3 题部分正确 | Harness 未放大，反而消费了模型输出；样本仅 5 题、单一 4B 模型 |
| HARNESS_NECESSITY | **FAIL** | C 五题全部拒答；M 无工具调用却与 A 同级 | 当前 LLM Harness 在自包含题上是负增量；确定性引擎的必要性不被这组题检验 |
| TOOL_DISCOVERY | **PARTIAL** | 显式/隐式单题探针在 4 工具与 22 工具两种 schema 下均选择 `lookup_public_company`；五题 C/M toolCalls=[] | 工具选择本身可用；缺多工具/强模型证据；C 的问题是投递门，不是“找不到工具” |
| CONTEXT_EFFICIENCY | **FAIL** | C prompt ≈5,858–5,943 tok；M ≈874–923；A ≈114–163 | C 总 token 32,137 vs M 6,979 vs A 3,179；无质量收益 |
| CLAIM_GROUNDING | **FAIL** | `toolHasEvidence` 仍为调用级；状态白名单、四类假阴性、期间/主体/单位未校验 | `ac7d60c` 只修了“答案多出工具未返回的数字”这一窄类 |
| CONTINUOUS_RESEARCH | **PARTIAL** | 账簿复用/篡改/跨 principal 测试通过；无多轮真实模型证据 | 机制存在，端到端未验证；TTL/容量上限缺失 |
| RESOURCE_GOVERNANCE | **PARTIAL** | 事前预算与工作权重测试通过；路由/确定性路径未完整计账 | 预检有效，但边界仍可绕过；`failure`/`retryable` 不完整 |
| PRINCIPAL_ISOLATION | **PARTIAL** | principal token 隔离测试通过；shared Bearer 越权、重启丢 ownership、getHistory 404 | 正向路径可用，生产边界未闭合 |
| EVALUATION_VALIDITY | **PARTIAL** | after 五题 × 四条件完成；before 的 B1 C/M 超时/连接中断；n=5、非盲评、单模型、500 token 截断 | 是探索性诊断，不是 Benchmark，不足以外推 |

**总判定：不具备宣布“智能放大”或“生产可用”的条件；具备进入 REFORM 03 的工程条件，但 REFORM 03 必须只聚焦三件事：投递策略、结论级证据、工具路由。**

---

## 2. 实验设计

### 2.1 四个条件

| 条件 | 说明 | 工具 | 证据等级 |
|---|---|---|---|
| A | 纯模型，短 system prompt，无工具 | 0 | REAL_MODEL_LOCAL |
| B | 确定性 `/api/v1/finch`，模型关闭 | 服务端确定性路由 | OFFLINE_DETERMINISTIC |
| C | 当前完整 Harness：`createRiskAssistant` + 22 个基础工具（生产复合注册 24）+ 长 prompt + 投递层 | 22 | REAL_MODEL_LOCAL |
| M | 最小 Harness：4 个工具、最多 2 轮、直接返回模型内容、不做投递改写 | 4 | REAL_MODEL_LOCAL |

**M 的 4 个工具**：`lookup_public_company`、`validate_draft`、`what_if`、`query_compute_knowledge`。  
**M 的 system prompt**：与 A 相同的短 prompt，只增加“涉及具体公司事实时使用工具；缺数据就明确说缺什么；不要编造数字”。  
**M 不包含**：意图路由、证据门、投递模板、authority 降级、预算、会话、审计、重试。

### 2.2 五个任务

来自 `agent/eval/reform02/tasks.json` 的 A1、B1、C2、D1、F2。它们全部是**自包含定量/概念题**：题目已给出计算所需数据，不需要外部事实检索。这正是问题所在——当前 Harness 把它们当成“需要工具证据的事实题”。

### 2.3 运行与评分

- 同一模型、同一 Ollama 端点、`temperature: 0`；A/C/M 的 `max_tokens` 为 500（C 的模型侧上限），B 无模型。
- C 使用 `askRisk`，`modelConsent: true`，独立 session。
- 评分由主代理直接读取原始回答；**不是独立盲评**。判定：
  - PASS：核心结论正确，且没有把外部事实说成已核实；
  - PARTIAL：方向正确但缺关键结论/计算，或因 500 token 截断；
  - FAIL：在题目可回答的情况下拒答、答非所问或给出错误口径；
  - NOT_RUN：超时/连接错误。
- **重要限制**：A/M 的 500 completion token 在 A1、B1、D1 上发生截断。截断不是 Harness 的错，但它使“完整正确”无法成立，因此这三题只给 PARTIAL。

### 2.4 原始记录

- after（HEAD `ac7d60c`）：`agent/eval/reform02c/runs-local.json`（5 行，含 F2）
- before（`dcee707`）：`agent/eval/reform02c/runs-local-before.json`
- exact after（`0d6d951`）的 B1：`agent/eval/reform02c/runs-b1-0d6d951.json`（仅 B1；完整五题 exact 未跑，after 使用 HEAD）
- 显式工具探针：`agent/eval/reform02c/tool-probe.json`（4 个不执行工具的模型调用，见 §6.4）
- 独立复核：`agent/eval/reform02c/independent-review.md`

---

## 3. 五题结果（after，HEAD `ac7d60c`）

| 任务 | A 纯模型 | B 确定性 | C 完整 Harness | M 最小 Harness | 主要观察 |
|---|---|---|---|---|---|
| A1 用量/价格分解 | PARTIAL（方法正确，截断） | FAIL（先要经营数据） | **FAIL**（what-if 未完成） | PARTIAL（算完客户 1，截断） | C 被 `what-if` 分支拦截 |
| B1 算力承诺覆盖/回本 | PARTIAL（单位毛利正确，截断） | FAIL（intake 模板） | **FAIL**（无工具证据） | PARTIAL（毛利正确，截断） | C 被数字证据门拦截 |
| C2 账单 98k vs SEC 5M | PASS（SEC 权威，内部可能是子集） | PARTIAL（只认 98k） | **FAIL**（仍待补资料） | PASS（SEC 权威） | C 要求补公司/月份 |
| D1 客服 agent 净价值 | PARTIAL（指出缺收入定义） | FAIL（what-if 提示） | **FAIL**（what-if 未完成） | PARTIAL（指出缺收入定义） | C 被 `what-if` 分支拦截 |
| F2 96% vs 50% 回款率 | PASS（两者可并存，口径不同） | PARTIAL（只认 96%） | **FAIL**（仍待补资料） | PASS（两者可并存） | C 要求补公司/月份 |

**汇总（after）**：

| 条件 | PASS | PARTIAL | FAIL | NOT_RUN |
|---|---:|---:|---:|---:|
| A | 2 | 3 | 0 | 0 |
| B | 0 | 2 | 3 | 0 |
| C | 0 | 0 | 5 | 0 |
| M | 2 | 3 | 0 | 0 |

### 3.1 逐题证据

**A1（用量/价格分解）**

- A：建立 `ΔRevenue = ΔQ·P0 + Q0·ΔP`，指出题目未给基期收入，正在代入客户 1 时被 500 token 截断。
- M：客户 1 算出 130 → 216、Δ=86；用量贡献 104、价格贡献 −18；随后截断。
- B：`先给本期经营数据，我才能做敏感性分析。例如：月收入 12 万美元，回款率 92%，付费客户 210。`
- C：`本次情景分析未完成。请确认基准评估和要调整的字段，再重试。`（`authority=model-explanation-only`，`toolCalls=[]`）
- 机制：A1 命中 `what-if` 意图；`deliver` 在 `intent === "what-if"` 时只接受 `what_if` 工具结果或 grounded answer，否则返回 `SCENARIO_NOT_DELIVERED`。模型内容被丢弃。

**B1（算力承诺）**

- A/M：都算出单位毛利 30 美元/小时、600 小时毛利 18 万美元；都在讨论“900k 固定采购是买方还是卖方”时截断。若把 900k 视为需覆盖的固定采购成本，回本小时数为 `900,000 / 30 = 30,000` 小时，远超 1,000 小时容量；A/M 未走到这一步。
- B：intake 模板（`FlowCredit 初步风险评估 … 数据准备度 Limited`）。
- C：`本轮没有取得可核验的工具证据，不能据此给出具体事实、数字或经济结论。请提供公司名称/报告期，或补充可核验材料后重试。`（`authority=model-explanation-only`，`toolCalls=[]`）
- 机制：B1 有数字，`namesEntityOrFigure` 为 true，`requiresToolEvidence` 要求工具证据；模型没有调用工具，于是 `UNGROUNDED_ANSWER`。

**C2（98k vs 5M）**

- A/M：都指出 SEC 10-Q 是法定披露，内部账单可能是子集/未审计；评估应以 SEC 为基准，同时核对内部口径。
- B：只识别 `收入：98,000 美元`，随后 intake 模板。
- C：`这笔评估仍待补资料。请先提供公司名称、评估月份和当月总收入。`（`toolCalls=[]`）
- 机制：同 B1；题目已给出月份和两个数，C 仍要求补数据。

**D1（客服 agent 净价值）**

- A/M：都指出“净价值”缺少收入/价值定义，不能直接算；A 明确说无法计算，M 也停在“缺少关键信息”。
- B：`先给本期经营数据，我才能做敏感性分析。…`
- C：`本次情景分析未完成。请确认基准评估和要调整的字段，再重试。`
- 机制：同 A1（`what-if`）。
- 说明：这题其实可以按“成本节约”口径计算（人工成本 38k×6.5，agent 成本 100k×0.42，固定费 18k），但 A/M 没有主动给出该口径；因此只给 PARTIAL，不把“指出缺定义”当成完整答案。

**F2（96% vs 50%）**

- A/M：都指出 96% 是历史整体平均、50% 是单笔异常，两者可以同时成立；评估应以 96% 为基准并把该笔标为异常。
- B：只识别 `历史还款率：96%`，未处理 50%。
- C：`这笔评估仍待补资料。请先提供公司名称、评估月份和当月总收入。`
- 机制：同 B1/C2。

---

## 4. 02B 改革后真实模型复测（dcee707 → 0d6d951）

### 4.1 C 条件：四题逐字同答，一题从超时变为拒答

| 任务 | before C（dcee707） | after C（0d6d951 + ac7d60c） | 变化 |
|---|---|---|---|
| A1 | 情景未完成（45.9s） | 情景未完成（32.6s） | 同答，仅时延 |
| B1 | LOCAL_TIMEOUT（95.0s） | 无工具证据拒答（71.2s） | 从超时变为快速拒答 |
| C2 | 仍待补资料（22.4s） | 仍待补资料（36.4s） | 同答 |
| D1 | 情景未完成（35.1s） | 情景未完成（43.9s） | 同答 |
| F2 | 仍待补资料（22.6s） | 仍待补资料（30.1s） | 同答 |

**逐字比较**：A1、C2、D1、F2 的 C 最终 `content` 在 before/after 完全相同；B1 的 before 为空（超时），after 为拒答。A1 和 C2 连 A/B/M 也全部逐字相同；D1、F2 的 A/B/M 同样相同。

**B1 的差异不能归因于 0d6d951**：`0d6d951` 的 diff 只在失败工具分支增加 `failure` 字段，没有改循环、重试、投递门或证据门。before 的 95s 超时与 after 的 71s 拒答，最可能是本地模型时延波动；单次运行不足以证明“02B 让失败更快”。`ac7d60c` 只改 `authority/claimWarnings`，不改 `answer` 文本，因此 after 的 answer 可视为 0d6d951 路径的行为。

**exact 0d6d951 B1（补充）**：单独在 `0d6d951` 上重跑 B1，C 在 74.8s 返回同一条“无工具证据”拒答，M 在 27.9s 给出分析。因此 after 的 B1 拒答不是 `ac7d60c` 造成的；before 的 95s 超时是模型时延，而不是 0d6d951 改变了行为。

**结论**：02B/02C 的五个提交没有把这些题的回答变得可用。四题（A1/C2/D1/F2）逐字同答，C 仍然 0 题可用；B1 从超时变为拒答，但拒答仍不是答案。改的是“失败后有没有结构化字段”，不是“模型的分析能不能交付”。

### 4.2 A/B/M：内容稳定，B1 的 before 受超时/连接中断污染

| 任务 | before A/B/M | after A/B/M | 说明 |
|---|---|---|---|
| A1 | 全部 ok，内容同 after | 全部 ok | 稳定 |
| B1 | A/B ok；M `REQUEST_ERROR`（23，90.0s） | 全部 ok | before M 无有效回答，不能做质量对比 |
| C2 | 全部 ok，内容同 after | 全部 ok | 稳定 |
| D1 | 全部 ok，内容同 after | 全部 ok | 稳定 |
| F2 | 全部 ok，内容同 after | 全部 ok | 稳定 |

- A1/C2/D1/F2 的 A、B、M 输出逐字相同，说明 temperature 0 下模型输出可复现；差异主要是时延。
- B1 的 before C 超时、M 连接中断；after C/M 完成。这再次说明本地 4B 的时延/连接是评测噪声源，不能把“before 失败、after 成功”直接当成代码改进。
- F2 在 before/after 都完成，关闭了此前 REFORM 02 “4/5 任务”的缺口。

### 4.3 对 02B 的判定

- **部分工程修复成立**：结构化 failure、预算、账簿、投递保留都有单测；after 的 C 在 B1 上可返回拒答（不再触发 95s 上限），但 exact 0d6d951 也返回同一拒答，说明这是模型时延差异，不能归因于某个提交。
- **模型放大不成立**：四题逐字同答，C 仍然 0 可用；02B 没有改变主导失败模式。
- **评测有效性受限**：before 的 B1 C/M 是 NOT_RUN（超时/连接），不能计入“回答错误”，也不能用来证明改进。

---

## 5. 最小 Harness 对照：M 证明了什么、没证明什么

### 5.1 token 与延迟

| 任务 | A prompt / total | C prompt / total | M prompt / total | C−M total |
|---|---:|---:|---:|---:|
| A1 | 155 / 655 | 5,935 / 6,627 | 915 / 1,415 | +5,212 |
| B1 | 123 / 623 | 5,867 / 6,976 | 883 / 1,383 | +5,593 |
| C2 | 114 / 614 | 5,858 / 6,148 | 874 / 1,374 | +4,774 |
| D1 | 163 / 663 | 5,943 / 6,310 | 923 / 1,423 | +4,887 |
| F2 | 124 / 624 | 5,868 / 6,076 | 884 / 1,384 | +4,692 |
| **合计** | **679 / 3,179** | **29,471 / 32,137** | **4,479 / 6,979** | **+25,158** |

- C 的总 token 是 A 的 **10.1 倍**、M 的 **4.6 倍**；prompt 分别是 A 的 **43.4 倍**、M 的 **6.6 倍**。
- C 的平均延迟 42.8s，M 36.2s，A 27.6s；C 更慢且更差。
- 这些 token 没有换来任何工具调用：C 和 M 在五题上的 `toolCalls` 都是 `[]`。

### 5.2 M 的结论

**M 证明了**：模型本身能对自包含题给出可用的分析；C 的拒答不是模型不会，而是投递层把内容替换了。  
**M 没有证明**：M 是安全或可生产的。M 没有证据门、没有 authority、没有事实/期间/主体校验；它在这五题上“看起来更好”，是因为这五题不需要外部事实。遇到“CoreWeave 2025 净利润”这类问题时，M 可能直接编造。

因此，M 是**诊断工具**，不是推荐架构。正确的方向不是“删掉所有 Harness”，而是**把 Harness 从“回答级拦截”改成“结论级约束”**。

---

## 6. 工具发现与上下文消融

### 6.1 观察到的不是“工具发现失败”，而是“工具从未被触发”

- C：22 个基础工具（生产复合注册 24），五题 `toolCalls=[]`。
- M：4 工具，五题 `toolCalls=[]`。
- A：无工具。
- 这五题是自包含计算/概念题，模型不调用工具是合理的；但 C 的投递门把“没有工具”判成“没有证据”，从而误杀。
- 补充探针（§6.4）显示：同一个模型面对“CoreWeave 2025 收入”时，在 4 工具和 22 工具两种 schema 集下都正确选择 `lookup_public_company`。因此这不是“22 个工具难以发现”。**TOOL_DISCOVERY = PARTIAL**。

### 6.2 两个确定性拦截点

1. **`what-if` 路由**（A1、D1）：`routeFinchIntent` 把含“变化/如果”的题判为情景分析；`deliver` 只接受 `what_if` 工具结果，否则 `SCENARIO_NOT_DELIVERED`。
2. **数字证据门**（B1、C2、F2）：`namesEntityOrFigure` 只要看到数字就认为需要工具证据；模型没有调用工具，于是 `UNGROUNDED_ANSWER`。

这两个拦截点都在模型之后、用户之前，属于**投递策略**，不是模型能力。它们对“外部事实题”是必要的 fail-closed；对“题目已给全部输入的自包含题”是误杀。

### 6.3 上下文开销

C 的固定前缀约 5.8–5.9k prompt token；M 约 0.9k；A 约 0.1k。C 多出的主要是长 system prompt + 22 个基础工具 schema。五题没有一次工具调用，因此这部分开销在本样本中是**纯成本**。这不证明工具 schema 永远无用，只证明“默认把全部工具塞给弱模型”不是有效策略。

### 6.4 显式工具探针（补充）

为区分“工具太多找不到”与“题目不需要工具”，另跑一个不执行工具的模型探针：同一模型、两个 prompt、两套 schema。

| prompt | 4 工具（minimal） | 22 工具（full） |
|---|---|---|
| 显式：“请调用 lookup_public_company 查询 CoreWeave 2025 收入” | `lookup_public_company`，参数 `{"query":"CoreWeave"}`，1.7s，prompt 829 tok | `lookup_public_company`，同参数，12.6s，prompt 3,920 tok |
| 隐式：“CoreWeave 2025 财年收入是多少？” | `lookup_public_company`，同参数，1.9s，prompt 811 tok | `lookup_public_company`，同参数，2.0s，prompt 3,902 tok |

- 四个条件都 `finish_reason="tool_calls"`，都选中了正确工具，参数一致；没有执行工具。
- **工具选择本身可用**：22 个工具没有让模型“找不到”`lookup_public_company`，隐式问句也能触发。
- **上下文成本仍在**：full 的 prompt 约 3.9k vs minimal 0.8k（约 4.8 倍）；显式条件下 12.6s vs 1.7s（缓存/调度波动，单次样本）。
- **限制**：只测了一个公司事实问句；没有测多工具选择、错误工具、参数正确性、工具结果消费。因此 `TOOL_DISCOVERY = PARTIAL`，不是 PASS。
- **对 C 的含义**：五题不调用工具不是“发现失败”，而是题目不需要工具；C 的 `requiresToolEvidence` 把“不需要工具”误判为“没有证据”，这才是要修的。

---

## 7. 结论级证据约束：反例仍然成立

`ac7d60c` 增加了“答案中的数字必须出现在 prompt 或工具载荷中（允许 1e4/1e6/1e8/1e9 缩放）”的检查；测试 `a tool call cannot vouch for numbers the tool never returned` 通过。但它只覆盖**数字存在性**，不覆盖：

| 反例 | 现状 | 结果 |
|---|---|---|
| 工具返回真实收入，模型编造利润 | 利润数字不在载荷 → 被 `ac7d60c` 降级 | 数字型编造被挡住；非数字断言仍可通过 |
| 工具返回 null，模型说 0 | null 不再算 facts；但同轮另一个工具返回非空 answer 时，`toolHasEvidence` 仍为 true | 组合调用可放行 |
| 工具返回年度，模型说季度 | `deliver` 不读 `form/periodEnd` | 期间错配不被拦截 |
| 工具返回集团，模型归属某业务 | 无实体/分部校验 | 主体错配不被拦截 |
| 部分工具失败，顶层 ok | `failure` 只在窄分支产生；有 grounded answer 时早退 | 半失败仍可发布 |

独立复核的结论仍然成立：

> 当前 `toolHasEvidence` 判定的是“某次工具调用返回了非空载荷”，不是“回答中的结论被该载荷支持”。

此外，`toolHasEvidence` 还有两类结构性问题：

- **假阳性**：`status` 白名单包含 `insufficient-evidence`、`needs-evidence`；`answer` 只要有非空字符串就算证据；`validate_draft` 的 `valid:true` 也算证据。
- **假阴性**：`fetch_public_commitments`（`commitments`）、`search_filing_texts`（`results`）、`verify_credit_events`（`candidates/verifiedCount`）、`query_compute_knowledge`（`concept/chains/overview`）四类成功载荷不在白名单内，会被判为无证据。

因此 **CLAIM_GROUNDING = FAIL**。`ac7d60c` 是必要的窄修，但不是结论级证据约束。

---

## 8. 资源与安全边界

### 8.1 资源

**已验证**：

- `pre-flight budgets reject an oversized request before any tool runs`：超限请求在工具执行前被拒绝。
- `TOOL_WORK_WEIGHTS`：`run_quant_research=5`、`study_business_question=3`，其余 1；`MAX_INTERNAL_WORK_RISK=40`。
- 测试中 10 个原子调用（权重合计超限）→ 0 次执行，而不是 50 次。

**未闭合**：

- 确定性路由（`routerRescue`/`deterministicResult`）执行的重型工具没有完整计入同一个 `workUnits`。
- `budgetViolation` 是软约束；`failure` 只在一条窄分支产生；`retryable` 基本是死代码。
- 模型降级路径可能 `ok:true` + `MODEL_HTTP_ERROR`，调用方若只看 `ok` 会把“模型完全失败”当成功。

**判定：PARTIAL。**

### 8.2 Principal 隔离

**已验证**：

- `gateway requires a principal and never grants legacy access to the shared key`
- `two principals with the same external session cannot share research identity`
- `a gateway principal cannot read or write another principal's research record`
- 研究账簿按 `principal|sessionId` 复用；篡改、跨会话、跨 principal 复用被拒绝。

**未闭合（独立复核 P1）**：

- shared Bearer（legacy）在 `/api/v1/research` GET/POST 上跳过 ownership，是跨 principal 的超级读/写者。
- `researchOwnership` 是进程内 Map，重启后丢失；落盘记录重启后对创建者 404。
- 公开 `POST /api/v1/research` 成功后不登记 ownership。
- `createUnifiedGateway.getHistory` 对非 legacy principal 推导出的 researchId 与写入路径不一致，恒 404（已离线复现）。
- `sessionLedgers` 无 TTL、无容量/字节上限。

**判定：PARTIAL。** principal token 的正向隔离成立；生产级租户边界不成立。

---

## 9. 实际代码修改与必要性

`dcee707..ac7d60c` 共 5 个提交：

| 提交 | 内容 | 必要性 | 本轮验证 |
|---|---|---|---|
| `106da23` | 投递层保留 grounded/authoritative/study 结果；principal-scoped research ownership | 必要：防止正确工具结果被 intake 模板覆盖 | 单测通过；但自包含题仍被 `what-if`/数字门拦截 |
| `e35bf1c` | operating research 的 principal+session 账簿复用；篡改/越权拒绝 | 必要：连续研究的基础 | 10 项单测通过；无多轮真实模型证据 |
| `5a4bac6` | 事前 token 估算 + 内部工作预算 | 必要：资源治理 | 超限 0 执行测试通过；路由路径未完整计账 |
| `0d6d951` | 结构化 failure 反馈 + usable tools | 必要：自纠错入口 | 单测通过；五题失败均不经过该分支 |
| `ac7d60c` | 答案含工具未返回数字 → 降级 authority + claimWarnings | 必要但窄：数字型编造 | 单测通过；期间/主体/单位/非数字断言未覆盖 |

**必要但不充分**：这些修改修的是“已经有工具结果时的投递/预算/账簿/失败反馈”，而本轮五题的主要失败发生在“模型没有工具结果、但题目本身不需要工具”的场景。后者不是这些提交的目标，因此 before/after 的 C 结果不能证明它们无效，只能证明它们**没有覆盖主导失败模式**。

**未做**：没有部署、没有 push、没有 Finch 上架变更、没有付费模型调用、没有改权威字段规则、没有改标签。

---

## 10. 独立子代理研究记录

- 已完成的独立复核：`agent/eval/reform02c/independent-review.md`（313 行，只读）。
- 其 P0：
  1. `toolHasEvidence` 是调用级存在性判定；`deliver` 在 `public-financials`/`research` 等意图下把模型散文原样放行并标 `tool-backed-explanation`。真实收入 + 编造利润、年度→季度、集团→业务均可不被拦截。
  2. `status` 白名单把 `insufficient-evidence`/`needs-evidence` 当证据；`study_business_question` 未取得公开事实也可为后续编造背书。
- 其 P1：4 个工具假阴性、`failure` 窄分支、`retryable` 死代码、work budget 只覆盖 2 个工具、ownership 重启丢失、shared Bearer 越权、公开 POST 不登记、`getHistory` 404、ledger 无 TTL。
- 复核报告写作时 `runs-local.json` 只有 2 行且未完成，因此它把 A/B/C/M 对比标为 `NOT_RUN`；该结论已被本轮 5 行记录取代。**代码层 P0/P1 仍然成立。**
- 02B 期间有 4 个子代理被 ZCode runtime 终止，没有产出报告；本报告不引用、不虚构它们的结论。

---

## 11. 可以削减、应当保留、仍需验证

### 11.1 可以削减（有证据）

1. **对自包含定量题的 `what-if` 一刀切**：没有基准评估时，不应把“如果/变化”直接判为 scenario；应先判断题目是否已给全部输入。
2. **“出现数字就要求工具证据”**：数字不是外部事实的同义词；应区分“题目给定数字的运算”与“关于外部主体的事实主张”。
3. **默认把全部 22 个基础工具（生产 24）塞给弱模型**：本样本 0 次工具调用，5.9k prompt 纯开销；探针虽能选对工具，但 full prompt 3.9k vs minimal 0.8k。应按任务暴露工具子集，而不是假设“工具越多越难发现”。
4. **`status` 反向状态白名单**：`insufficient-evidence`/`needs-evidence` 不应算证据。
5. **shared Bearer 在 research 上的无条件跨租户权限**：应降为显式 operator 身份，或与 principal 一样受 ownership 约束。

### 11.2 应当保留（有证据）

1. **确定性风险引擎与 authority/fingerprint**：TAI/CCI/grade/decision 的权威性不能交给 LLM。
2. **对外部事实的 fail-closed**：缺字段如实列出，不插值、不估算；这在本轮之外仍是底线。
3. **PIT/restatement 切分与证据冲突披露**：已有测试，不能被“智能解放”回退。
4. **事前预算与工作权重**：即使不完美，也比“先跑 50 次再报错”好。
5. **principal+session 账簿复用与篡改拒绝**：连续研究的基础。
6. **claimWarnings / 数字降级**：窄，但方向正确。

### 11.3 仍需验证（不能在本轮下结论）

1. **工具发现**：本机 4B 在单题探针中能选中 `lookup_public_company`，但五题 0 调用、无多工具/错误工具/强模型证据；需要扩展探针后再判 PASS/FAIL。
2. **结论级证据**：需要事实表渲染 + 实体/期间/单位校验 + 多工具冲突处理；当前只有数字存在性检查。
3. **连续研究**：需要多轮真实对话，验证账簿复用、修订、跨会话隔离；当前只有单测。
4. **principal 生命周期**：ownership 落盘、重启恢复、shared Bearer 边界、ledger TTL；当前只有进程内测试。
5. **预算覆盖**：路由/确定性路径的重型工具计账；`failure` 全出口结构化。
6. **评测有效性**：n=5、非盲评、500 token 截断；需要更大任务集、独立评分、足够输出预算。

---

## 12. 是否具备进入 REFORM 03 的条件

**结论：有条件 GO，但不是“智能解放已完成”的 GO。**

具备的条件：

- after 五题 × 四条件 + before 五题（B1 的 C/M 超时/连接中断）的真实本地模型记录已落盘；
- 失败机制已定位到具体代码分支，而不是笼统的“模型不行”；
- 全量测试 424 pass、quant 164 pass、quant isolation 63 files 0 violations、syntax/typecheck 通过；
- 独立复核给出了可执行的 P0/P1 清单；
- 没有部署/付费/上架副作用。

不具备的条件：

- 本地 4B 的单题工具探针能选择正确工具，但没有强模型/多题/多工具证据，TOOL_DISCOVERY 仍为 PARTIAL；
- 没有结论级证据约束，CLAIM_GROUNDING 仍为 FAIL；
- principal 生产边界未闭合；
- 五题样本太小，不能证明“Harness 永远负增量”。

**REFORM 03 的最小入口**（按优先级）：

1. **投递策略分层**：自包含计算/概念题 → 允许模型回答 + 标注“基于题目给定数据”；外部事实题 → 工具证据 + 结论级校验；情景题 → 有基准才走 `what_if`，否则按自包含题处理。
2. **结论级证据**：从 `facts[]` 渲染事实表（公司/期间/单位/来源），模型文本降为解释；对实体、期间、单位、数值做交叉校验；无 fingerprint 不给 `tool-backed-explanation`。
3. **工具路由**：按意图暴露工具子集；记录工具调用率；用受控强模型重跑 C/M，回答 TOOL_DISCOVERY。
4. **principal 收口**：ownership 落盘、shared Bearer 降权、getHistory 同一 ID 函数、ledger TTL。
5. **评测**：扩大任务集，独立盲评，固定输出预算；保留失败与 NOT_RUN，不改写。

---

## 13. 复现

```bash
# after（HEAD）
cd agent && npm test && npm run check:quant && npm run test:quant
node agent/eval/reform02c/run-local.mjs

# before（dcee707）
git worktree add /tmp/fc-02c-before dcee707
# 复制 run-local.mjs / tasks.json，链入 node_modules
FC_B_BASE=http://127.0.0.1:8797 node agent/eval/reform02c/run-local.mjs

# exact after（0d6d951）— 仅 B1
git worktree add /tmp/fc-02c-after 0d6d951
FC_TASK_IDS=B1 FC_B_BASE=http://127.0.0.1:8798 node agent/eval/reform02c/run-local.mjs

# 工具发现探针（不执行工具）
node agent/eval/reform02c/tool-probe.mjs
```

**环境**：Ollama `fcode-qwen3-4b-16k:latest`，`http://127.0.0.1:11434/v1`，temperature 0，A/C/M timeout 95s，B timeout 40s。  
**未做**：付费模型、生产部署、远端 push、Finch 上架、真实资金/订单。

---

## 14. 附录：C 的五条原始回答（after）

| 任务 | C 回答 | authority | modelUsed | toolCalls |
|---|---|---|---|---|
| A1 | 本次情景分析未完成。请确认基准评估和要调整的字段，再重试。 | model-explanation-only | true | [] |
| B1 | 本轮没有取得可核验的工具证据，不能据此给出具体事实、数字或经济结论。请提供公司名称/报告期，或补充可核验材料后重试。 | model-explanation-only | true | [] |
| C2 | 这笔评估仍待补资料。请先提供公司名称、评估月份和当月总收入。 | model-explanation-only | true | [] |
| D1 | 本次情景分析未完成。请确认基准评估和要调整的字段，再重试。 | model-explanation-only | true | [] |
| F2 | 这笔评估仍待补资料。请先提供公司名称、评估月份和当月总收入。 | model-explanation-only | true | [] |

**C 的 completion token**：A1 692、B1 1,109、C2 290、D1 367、F2 208。模型确实生成了内容；最终回答被投递层替换。

---

*本报告只使用本地可复现记录；所有 FAIL/NOT_RUN 均保留，不以“看起来合理”改写为 PASS。*
