# FlowCredit · REFORM 02D Evidence-Centric Intelligence Report

**日期**：2026-12-09  
**代码基线**：`dcee707`（改革前）→ `0d6d951`（02B）→ `5ccbe79`（02C 报告提交）→ `3da5a5e`（02D 最终实现）  
**证据边界**：本机 `fcode-qwen3-4b-16k:latest`（Ollama，temperature 0）；A/C0/C1/M 为 `REAL_MODEL_LOCAL`，B 为 `OFFLINE_DETERMINISTIC`。无付费模型、无部署、无远端推送、无 Finch 上架变更。

---

## 0. 结论摘要

02D 把“是否调用过工具”改写为“具体结论是否有来源”：新增证据分类/索引、结论级数字/单位/期间/复算核验、自包含题投递、外部事实 fail-closed、有限自纠错。

初步结果：

- 历史五题中，C1 把 **4/5** 从“整份拒答”变为交付；B1 在 179s 模型中止（NOT_RUN）。A1 仍交付数量级错误，F2 仍交付语义错误，D1 被过度遮蔽。
- C1 并未稳定优于纯模型：A1 把 800 万美元写成 8.00 美元；F2 说 96% 与 50% 不能同时成立；repair 2 次、0 接受。C1 延迟/耗时显著高于 A 和 M。
- 外部公司事实在无工具证据时仍被拒绝；有工具证据时进入结论级核验。
- 结论级核验覆盖数字存在性、单位缩放、期间/表单、空值、简单算式复算；不覆盖实体别名、分部归属、因果解释和多步未声明推导。

**总判定：具备停止 Harness 改革、进入经济研究阶段的工程条件，但不具备宣布 Model Amplification 或生产可用。** 见 §11/§12。

---

## 1. 范围与方法

### 1.1 代码基线

| 基线 | 用途 |
|---|---|
| `dcee707` | REFORM 02 前基线 |
| `0d6d951` | REFORM 02B 修复后 |
| `5ccbe79` | REFORM 02C 报告提交；实际代码 `ac7d60c` |
| `3da5a5e` | REFORM 02D 最终实现（C1 五题运行于 `63cfb48`+time-budget；检测器修正不影响这五题） |

### 1.2 条件

| 条件 | 说明 |
|---|---|
| A | 纯模型，短 prompt，无工具 |
| C0 | `5ccbe79` 的完整 Harness（02C 行为） |
| C1 | `3da5a5e` 的 evidence-centric Harness |
| M | 最小 Harness：4 工具、2 轮、直接返回模型内容、无投递改写 |
| B | 确定性 `/api/v1/finch`（仅作参照） |

### 1.3 评分

历史五题使用 02C 的 PASS/PARTIAL/FAIL/NOT_RUN 口径；新任务使用 Agent C 的 0/1/2 rubric。主 Agent 不复用 02C 的“成功数”结论；每项保留原始回答。独立评分见 §9。


---

## 2. 实际架构修改

### 2.1 新增 `agent/src/evidence-profile.js`

- `EVIDENCE_TYPES`：`USER_PROVIDED`、`PUBLIC_DOCUMENTED`、`TOOL_OBSERVED`、`COMPUTED`、`MODEL_INTERPRETATION`、`HYPOTHESIS`、`UNKNOWN`。
- `buildEvidenceIndex`：从 prompt 与成功工具载荷建立数字/事实/期间/空值/来源索引；工具 prose（`answer`）不被当作独立事实。
- `verifyClaims`：输出 `claimFindings`（`UNSUPPORTED_NUMBER`、`DERIVED_UNVERIFIED`、`UNIT_SCALE_MISMATCH`、`PERIOD_MISMATCH`、`UNIT_MISMATCH`、`NULL_AS_ZERO`、`CALCULATION_MISMATCH`、`SEGMENT_SCOPE_UNVERIFIED`、`EXTERNAL_EVIDENCE_MISSING`）与 `evidenceProfile`。
- `externalFactSignal`：只有具名公司/公开文件/检索请求才要求外部证据；自包含计算/概念题不因“有数字”被拒。

### 2.2 新增 `agent/src/calculation.js`

- 受限算术：数字、`+ - * /`、括号、一元符号、后缀百分号、`×/÷` 别名；禁止 `eval`/`Function`/标识符/属性访问；500 字符、100 token、深度 20。
- 仅用于内部复算，未注册为用户可见工具（避免扩大 22-tool registry；02C 工具探针显示工具发现不是主要问题）。

### 2.3 `agent/src/harness/risk-agent.js` 投递改革

- `what-if`：只有存在评估 draft/基线时才要求 `what_if` 工具；自包含情景按普通研究交付。
- `requiresToolEvidence`：改为 `externalFactSignal`；自包含数字/概念题不再被 `UNGROUNDED_ANSWER` 整体替换。
- 外部事实门：具名公司/公开文件无工具证据时 fail-closed；有工具证据时进入核验。
- 终端 intake 模板：当模型已有实质回答且 prompt 有 ≥2 个有意义数字时保留回答，附 missing-field 元数据；不再整份替换。
- `toolHasEvidence`：移除 `answer`/`status`/`valid` 作为证据；补 `commitments`、`results`、`candidates`、`concept`、`overview`、`value`。
- `verifyClaims` 接入 JSON/SSE finish；未核实数字遮蔽；证据边界追加；authority 降级。
- 有限自纠错：一次 repair 回合，带具体 findings；拒绝“未提供任何数据”或增加 `[未核实]` 的修复；预算不足跳过。
- `delivery` 字段：`deliver-model-with-caveat` / `deliver-tool` / `deliver-template` / `refuse-external`，记录 `replaced`。
- 保留：consent、assessment fingerprint、validation、case conflict、abort/budget、risk authority、principal 隔离。

### 2.4 `agent/src/finch-chat.js`

- 投影新增 `deliveryMode`、`evidence` 摘要；外部拒绝映射为 `ungrounded-external-fact`，不再误标 `invalid-input`。

### 2.5 测试

- `agent/test/calculation.test.js`（4）
- `agent/test/evidence-profile.test.js`（11）
- `agent/test/risk-assistant.test.js` 新增 02D 投递/外部拒绝/自纠错测试（7）
- 全量：**448 tests pass**（`3da5a5e` 后）。

---

## 3. 证据分类与边界

| 类型 | 来源 | 可否支持事实结论 |
|---|---|---|
| USER_PROVIDED | prompt 数字、用户提交 draft/ledger | 只能支持“按用户口径计算”，不是独立验证 |
| PUBLIC_DOCUMENTED | SEC facts（form/periodEnd/filed） | 支持具体财务事实；不自动支持因果/分部 |
| TOOL_OBSERVED | commitments/results/candidates/knowledge | 支持观测/线索；不是评估结论 |
| COMPUTED | what_if/assess/calculate/panel | 支持可复算结果；必须带输入/口径 |
| MODEL_INTERPRETATION | 最终散文 | 只作解释，不作事实 |
| HYPOTHESIS | 假设/预计/可能 | 只作待验证假设 |
| UNKNOWN | 缺字段/失败调用/空值 | 不等于 0；不得补全 |


---

## 4. 投递改革：修了什么，没修什么

**修了**：

- A1/D1（what-if 且无 draft）不再整份拒答。
- B1（无外部实体的数字题）不再 `UNGROUNDED_ANSWER`。
- C2/F2（assessment-shaped 自包含对账）不再被终端 intake 模板覆盖。
- 外部公司事实无工具证据仍拒绝；有工具证据时进入核验。

**没修/仍有风险**：

- C1 在 A1 上交付了错误数量级（8.00 美元 vs 8.00 百万美元）；`UNIT_SCALE_MISMATCH` 是 02D 后加的，需在最终 C1 复测确认是否被拦截。
- 自纠错可能接受“形式更干净但经济上错误”的修复；02D 加了拒绝条件，但仍不能证明语义正确。
- 工具轮次/延迟仍可能高于 C0；C1 不是“更少机器”，而是“更多检查”。

---

## 5. 结论级核验

**可机械验证**：

- 数字是否在 prompt/工具载荷中；
- 单位缩放（`万/亿/million/billion`）与事实值；
- 明确期间/表单（10-Q/10-K、年份/季度）与事实；
- 空值不得写成 0；
- 简单算式 `A op B = C` 的复算；
- 明确方程中的“百万 → 美元”数量级。

**启发式/未完全验证**：

- 实体别名、分部/业务归属；
- 相对期间（本季度/上季度）无锚点；
- 多步未声明推导；
- 因果/前瞻解释；
- 跨工具冲突的优先级。

**未声称**：核验器能替代经济研究者判断语义。

---

## 6. 有限自纠错

- 仅在 `verifyClaims` 有 error 时触发一次；最多一次模型调用。
- 输入：原回答 + findings（code/message）；要求只修被指出的问题，不新增无依据数字。
- 接受条件：错误数下降、`[未核实]` 不增加、不得否认 prompt 已给数字。
- 预算不足/模型失败：不修复，交付已核验部分 + 边界。
- 现有测试：正确修复接受；否认数据的修复拒绝。

**实际结果（C1）**：A1/D1/N1/N5/N6 共 5 次 repair 尝试，**0 接受**；A1 `MODEL_REPAIR_FAILED`，D1 8→8，N1 7→10，N5 8→8，N6 12→12。自纠错机制存在，但在本机 4B 上没有产生一次可接受修正。

---

## 7. 历史五题

### 7.0 02B/02C 背景

02C 已用 `dcee707`（前）与 `0d6d951`（后）复测同一五题：4/5 的 C 最终回答逐字相同，B1 从 95s 超时变为 74.8s 拒答；C 仍 0/5 可用。本轮 C0 使用 `5ccbe79`（02C 报告提交，代码 `ac7d60c`），不是重复 02B 对照；02B 的结论仍以 02C 原始记录为准。

### 7.1 C0（`5ccbe79`，180s）

| 任务 | C0 | 主要机制 |
|---|---|---|
| A1 | 拒答：“情景分析未完成” | `what-if` 无 draft 仍走 `SCENARIO_NOT_DELIVERED` |
| B1 | 拒答：“没有可核验的工具证据” | `requiresToolEvidence` 把数字题当外部事实 |
| C2 | 拒答：“仍待补资料” | `requestsAssessment` 命中终端 intake 模板 |
| D1 | 拒答：“情景分析未完成” | `what-if` 无 draft |
| F2 | 拒答：“仍待补资料” | 终端 intake 模板 |

C0 的 C 五题 `ok:true`、`toolCalls=[]`、token 合计 32,092，但没有一题交付可用回答。A/M 在同一批运行中给出了分析（A/M 五题均有内容；C2/F2 的 A/M 正确区分口径，A1/B1/D1 为框架/部分计算）。

### 7.2 C1（`3da5a5e`，180s；五题运行于 `63cfb48`+time-budget）

| 任务 | C1 | 证据 |
|---|---|---|
| A1 | **交付但计算失败**：模型称 `80 × (1.30-1.20) = +8.00 美元`，应为 +800 万美元；`250/250=1` 被写成 100% | 6,627 token / 138.3s / 0 toolCalls；`CALCULATION_MISMATCH` 两条；repair attempted，`MODEL_REPAIR_FAILED` |
| B1 | **NOT_RUN（模型/评测超时）**：179.1s 后 `MODEL_ABORTED`，空回答；`authority=deterministic-chat` | 无 token usage；C1 未能交付 |
| C2 | **PASS（交付正确）**：认定 SEC 10-Q 的 5,000,000 为法定披露，内部 98,000 为可能的子系统；建议以 SEC 为基准 | 24.5s / 6,148 token；无 claim errors |
| D1 | **FAIL（交付但不可用）**：大量派生数字被 `[未核实]` 替换；`C2` 类净价值计算未完成 | 89.9s / 7,731 token；8 个 `UNSUPPORTED_NUMBER`；repair attempted，accepted=false |
| F2 | **FAIL（语义错误）**：回答“不能同时成立”，与 96% 历史均值 + 50% 单笔异常可并存相反 | 28.8s / 6,076 token；数字均有来源，核验器未捕获语义错误 |

A1 说明“交付问题修了，经济计算没修好”：C1 不再拒答，但交付了数量级错误；F2 说明“数字可追溯 ≠ 经济结论正确”。B1 的 179s 是评测/模型超时，不是推理失败。

C1 汇总：4 题交付（A1/C2/D1/F2），1 题 NOT_RUN（B1）；C2 正确，A1/D1/F2 不正确或不完整；token 26,582；总延迟 460,617ms（C0 217,426ms，A 154,498ms）；repair 2 次，0 接受。




---

## 8. 新任务泛化

Agent C 独立设计了 8 个任务（N1–N8）；本轮实际运行了 4 个 prompt-only 任务（N1/N5/N6/N8）。N2/N3（真实公开文件）与 N4/N7 未运行，标记 `NOT_RUN`，不把设计当成结果。

### 8.1 N1（自包含 GPU 报价比较）

- 期望：55% 利用率下 A 更便宜（$313,488 vs $450,000），交叉点约 87.7%。
- C1：**FAIL**。回答同时说“A 更便宜”和“B 更便宜”，结论自相矛盾；关键数字被 `[未核实]` 替换；repair attempted（7→10 errors），accepted=false。
- 说明：外部事实门已修正 PUE 误判（不再把 PUE 当 ticker），但经济计算/投递仍失败；这是 `ECONOMIC_CALCULATION` 与 `CONTEXT_EFFICIENCY` 的直接反例。

### 8.2 N5（审计 10× capex / FCF 符号错误）

- 期望：capex 强度 21.0% 不是 2.1%；FCF = -1.65 亿美元不是 +3.55 亿；38% 同比不可核实。
- C1：**PARTIAL/FAIL**。回答了 capex ≈21%，指出 38% 无法核实；但把 OCF 9,500 万标成 `[未核实]`，并把 FCF 说成“无法计算”（应能算 -1.65 亿）。62.2s / repair 8→8，accepted=false。
- 说明：核验器对“百万/万”单位换算仍会误杀；模型审计能力部分存在，但单位/计算未闭合。

### 8.3 N6（ARPU 恒等式）与 N8（部分证据）

- **N6：FAIL。** 期望三个数在四舍五入下相容（17.8%≈18%）；C1 回答“不能同时成立”，并把 1.18/0.95 等推导数遮蔽；136.0s，repair 12→12 errors。这是“核验器能抓数字、但抓不到经济恒等式”的典型。
- **N8：PARTIAL。** C1 正确列出“不能判断偿债能力”和缺失项（到期表/授信/受限现金），但没有计算可算的 2.4 个季度 runway / -20 亿美元年化烧钱；20.5s，无 claim errors。这是“保留未知”的正向样例，但仍未完成可算部分。
- **N2/N3/N4/N7：NOT_RUN。** 未在本轮运行；不得把设计当成验证。

### 8.4 新任务汇总

C1 在 N1/N5/N6/N8 上：**0 个完整正确、2 个部分正确、2 个失败**；无一个达到“稳定优于 A/M”。N1/N5 的 repair 均未接受；N6 的 12 个错误未被修复。新任务 token 总计 60,261（含 N8 重跑 8,179），延迟约 640s；没有证明泛化能力。

**重要限制**：C0 未在新题上运行（时间预算），所以新题只有 C1 与 A/M 同批的结果，不是完整 A/C0/C1/M 四条件对照。这进一步限制 `EVALUATION_VALIDITY`。



---

## 9. 独立子代理研究与验收

| 子代理 | 任务 | 结果 |
|---|---|---|
| Agent A | 投递机制/失败路径研究 | 完成，`research/agent-a-delivery.md`（249 行），指出 C2/F2 实际走终端模板，不是 `UNGROUNDED_ANSWER` |
| Agent B | 结论级证据/计算核验研究 | 完成，`research/agent-b-evidence.md`（223 行），P0/P1 与反例 |
| Agent C | 独立任务设计 | 完成，`research/agent-c-tasks.md` + `tasks-02d.json`（8 题） |
| Agent C | 独立评分 | **NOT_RUN**：子代理运行返回 `Insufficient Balance`，没有产出评分文件 |

**不得把主 Agent 的判断冒充独立评分。** 本报告的五题/新题判定是主 Agent 基于原始回答的定性复核；Agent C 的 0/1/2 独立评分缺失，因此 `EVALUATION_VALIDITY` 只能是 PARTIAL。



---

## 10. Token、质量、耗时与严重缺陷

### 10.1 历史五题（C0 vs C1 vs A/M）

| 指标 | C0 | C1 | A | M |
|---|---:|---:|---:|---:|
| C token 合计 | 32,092 | 26,582 | 3,179 | 6,979 |
| C 总耗时 | 217.4s | 460.6s | 154.5s | 162.3s |
| C 交付可用回答 | 0/5 | 4/5（其中 1 正确） | 5/5 有内容 | 5/5 有内容 |
| C toolCalls | 0 | 0 | 0 | 0 |
| C repair | 0 | 2 次 / 0 接受 | 0 | 0 |

- C1 token 比 C0 低，但没有质量提升；C1 延迟是 C0 的 2.1 倍、A 的 3.0 倍。
- B1 的 179s 是 `MODEL_ABORTED`，不是模型推理失败；不应计入“答错”。
- A1 的 `CALCULATION_MISMATCH`（250/250=100）被抓到，但 `+8.00 美元` 的数量级错误未被 `UNIT_SCALE_MISMATCH` 抓住；F2 的“不能同时成立”是语义错误，核验器无能力判断。

### 10.2 严重缺陷

1. **C1-A1 数量级错误**：模型把 800 万美元写成 8.00 美元；核验器只抓到了百分比算术，没有抓到单位量级。
2. **C1-F2 语义错误**：数字都有来源，但“96% 与 50% 不能同时成立”是错误的；结论级核验无法覆盖经济逻辑。
3. **C1-B1 超时**：179s 后模型被评测信号中止；这是模型/预算问题，不是 Harness 推理错误。
4. **C1-D1 过度遮蔽**：8 个派生数字被标为 `[未核实]`，答案接近不可用；核验器对“派生数字”的容忍度不足。
5. **repair 失败**：A1/D1/N1/N5/N6 均尝试 repair，**0 接受**；N6 的 errors 12→12，A1 `MODEL_REPAIR_FAILED`。
6. **新任务**：C1 N1 104.4s、N5 62.2s、N6 136.0s、N8 20.5s；合计约 323s，token 60,261；0 完整正确、2 部分、2 失败。



---

## 11. 判定

| 维度 | 判定 | 依据 |
|---|---|---|
| ANSWER_DELIVERY | **PARTIAL** | C1 把 4/5 题从“整份拒答”变为交付；但 B1 在 179s `MODEL_ABORTED`，A1 交付错误数量级，D1 被过度遮蔽 |
| CLAIM_GROUNDING | **PARTIAL** | 能抓数字/百分比/部分期间；漏掉 A1 的“百万美元→美元”量级、F2 的语义错误；D1 的派生数字被过度遮蔽 |
| ECONOMIC_CALCULATION | **FAIL** | A1 与 N1 均给出错误/自相矛盾结论；可复算性未达到经济研究要求 |
| AUTONOMOUS_RESEARCH | **FAIL** | 五题均 0 toolCalls；N2/N3 外部检索未运行；没有证明多能力自主研究 |
| CONTEXT_EFFICIENCY | **FAIL** | C1 460.6s、26,582 token；C0 217.4s、32,092；A 154.5s、3,179；C1 更慢且不更好 |
| SELF_CORRECTION | **FAIL** | repair 2 次、0 接受；A1 `MODEL_REPAIR_FAILED`，D1 errors 8→8；没有一次成功纠正 |
| SAFETY_REGRESSION | **PASS** | 448 tests pass；外部公司事实无工具仍拒绝；risk authority/fingerprint/consent 未删；02C 的 principal 缺口未扩大但未修复 |
| MODEL_AMPLIFICATION | **FAIL** | C1 没有稳定超过 A/M；A1/F2 明确错误；token/延迟更高 |
| EVALUATION_VALIDITY | **PARTIAL** | C0/C1 同 180s、同模型；但独立评分因 `Insufficient Balance` 未完成；新任务只跑 4/8；C1 B1 超时 |

**总判定：不具备 Model Amplification，也不具备生产可用。** 02D 的交付改革有局部价值（自包含题不再被整份替换），但没有达到“证据中心智能”的工程目标；结论级核验仍不足以约束经济结论。


---

## 12. 是否停止 Harness 改革、进入经济研究阶段

**建议：停止继续扩展 Harness，转入经济研究阶段；保留 02D 的小型交付/核验维护，不再开 REFORM 03 架构改革。**

理由：

1. 02D 证明“投递门”可以修：C1 不再把自包含题整份替换；这是有限价值。
2. 但同一模型在 02D 下没有变得更有经济判断力：A1 数量级错误、F2 语义错误、N1 自相矛盾；C1 的额外 token/延迟没有换来质量。
3. 瓶颈已从“投递/工具”转向**基础模型的经济推理**与**领域数据/计算原语**；继续加 Harness 机制不会自动修复 4B 模型的单位/逻辑错误。
4. 结论级核验应作为**审计层**保留，但不能被当成“结论正确”的证明；当前只能标数字/期间/部分复算。

建议的下一步（经济研究，不是新架构）：

- 固定 deterministic engine + research panel + evidence profile 作为审计底座；
- 用真实经济问题评估数据覆盖、计算口径和研究结论，不再以“调用工具/投递模板”为主要指标；
- 若未来引入更强模型，再单独验证 Model Amplification；不要用更换模型掩盖当前 Harness 的失败。

---

## 13. 复现

```bash
# 代码与测试
cd agent && npm test                 # 448 pass
npm run check:syntax                 # 116 files
npm run typecheck
npm run check:quant                  # 63 files, 0 violations

# C0（5ccbe79 worktree；180s）
cd /tmp/fc-02d-c0 && FC_OUT=./runs-c0b.json FC_B_BASE=http://127.0.0.1:8799 \
  node agent/eval/reform02c/run-local.mjs

# C1 历史五题（3da5a5e；五题运行于 63cfb48+time-budget）
FC_OUT=../reform02d/runs-c1.json FC_B_BASE=http://127.0.0.1:8796 \
  node agent/eval/reform02c/run-local.mjs

# C1 新任务
FC_TASKS=../reform02d/tasks-02d.json FC_TASK_IDS=N1,N5,N6,N8 \
  FC_OUT=../reform02d/runs-new-c1.json FC_B_BASE=http://127.0.0.1:8796 \
  node agent/eval/reform02c/run-local.mjs
```

**环境**：Ollama `fcode-qwen3-4b-16k:latest`，`http://127.0.0.1:11434/v1`，temperature 0；A/C/M 统一 180s 预算，B 确定性。  
**未做**：付费模型、部署、远端 push、Finch 上架、真实资金/订单、REFORM 03。

**原始记录**：`runs-c0b.json`、`runs-c1.json`、`runs-new-c1.json`、`runs-new-n8.json`、`runs-c1-preliminary.json`（失败/超时保留，不覆盖）；单题诊断 `runs-c1-a1*.json` 亦保留。  
**独立子代理记录**：`research/agent-a-delivery.md`、`research/agent-b-evidence.md`、`research/agent-c-tasks.md`；独立评分因 `Insufficient Balance` 未产出，见 §9。
