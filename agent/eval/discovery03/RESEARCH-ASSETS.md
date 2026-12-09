# Discovery 03 · 研究资产索引

**研究时点**：2026-12-09  
**原则**：知识来自真实研究；每条知识有定义、适用范围、方法、错误/反例、证据与不确定性；不把单一企业经验升级为普遍规律。

## 1. 可复用经济知识

| 资产 | 位置 | 内容 |
|---|---|---|
| 完整知识记录 | `knowledge/records.json` | 10 条：RPO、受限现金、债务/租赁、集团 vs 分部、毛利率与 D&A、现金 Capex vs 总投入、D&A vs 维持性 Capex、期间对齐、公式 vs 算术、token/Agent 单位经济 |
| 知识选择与格式化（研究） | `knowledge.mjs` | 关键词选择 + 紧凑知识包；含 v2 公式模板 |
| 生产知识包 | `agent/src/economic-knowledge.js` | 默认关闭；`FC_ECONOMIC_KNOWLEDGE=on` 时注入 system prompt |
| 注入点 | `agent/src/llm/risk-prompt.js`、`agent/src/harness/risk-agent.js`、`agent/src/server.js` | 只追加 system prompt；不改工具/权威边界 |
| 知识测试 | `agent/test/economic-knowledge.test.js` | 选择、格式化、默认不注入 |

## 2. 公式选择实验

| 资产 | 位置 | 内容 |
|---|---|---|
| 新问题 | `formula-questions.json` | F1–F8，独立于 Discovery 02 S1–S5 |
| A/B/C 第一轮 | `formula-runs.json` | A 纯模型、B +calculate、C +calculate+知识（v1） |
| C v2 复测（格式修复前） | `formula-runs-v2.json` | 仅 F2/F5/F6/F8；知识包只输出前 3 条 method，追加公式模板被截断，故未生效 |
| C v2 复测（格式修复后） | `formula-runs-v2b.json` | 仅 F2/F5/F6/F8；知识 v2 公式模板完整注入 |
| 自动评分 | `formula-scores.json`、`score-formula.mjs` | 数值/限定词；非主评分 |
| 独立评分 | `research/agent-c-scoring.md` | Agent C 的 0–1 rubric；主评分 |
| 效率 | `efficiency.json`、`efficiency.mjs` | token、时间、分/ token |
| 一致性检查 | `consistency.json`、`consistency.mjs` | 报告/数据/案例 31 项关键值断言 |

## 3. FlowCredit 真实对话实验

| 资产 | 位置 | 内容 |
|---|---|---|
| 知识开启 | `flowcredit-knowledge-on.json` | 4 题（F1/F2/F6/F8），FC_ECONOMIC_KNOWLEDGE=on |
| 知识关闭 | `flowcredit-knowledge-off.json` | 同 4 题，默认关闭 |
| 运行器 | `flowcredit-research.mjs` | 真实 `/api/v1/agent/ask`，保留 answer/tools/usage/evidenceProfile |
| 显式工具诊断 | `flowcredit-explicit-tool.json` | 用户显式要求 calculate 后，模型调用但公式仍错（185/225） |

## 4. AI 原生数据与案例

| 资产 | 位置 | 内容 |
|---|---|---|
| 数据源调查 | `research/agent-a-data-sources.md` | API 定价、GPU 租金、benchmark、能耗；URL/访问日/证据等级/限制 |
| 单位经济案例 | `case/README.md`、`case/unit-economics.mjs`、`case/unit-economics.json` | $0.60/1M 输出 token vs H100 GPU 小时成本；盈亏平衡吞吐/利用率；spot/RunPod/on-demand |
| 原始报价 | 见案例 README | DeepSeek、RunPod、CoreWeave、NVIDIA；访问日 2026-12-09 |

## 5. 独立审查

| 资产 | 位置 | 内容 |
|---|---|---|
| Agent A | `research/agent-a-data-sources.md` | AI 原生数据来源与推荐方向 |
| Agent B | NOT_RUN | 两次限时尝试超时；未产出独立审查文件 |
| Agent C | `research/agent-c-scoring.md` | 独立评分与失败模式 |

## 6. 已成立的事实级结论

1. `calculate` 只保证算术，不保证公式；F6/F8 全条件失败主要是公式/量纲选择，不是算错。
2. 知识 v1 对均值有小幅提升（C 0.664 vs B 0.631），但代价是 2.56x token；C/B 差 <0.07，单样本不能称稳定效应。
3. 知识 v2 的 +0.24（4 题）主要来自 F2 单题（受限现金不再二次扣减）；F6 反而退步。
4. FlowCredit 知识开启时 0 次 `calculate`，数字被 `[未核实]`；知识关闭时 5 次 `calculate`，但有错误公式。单样本，不能归因。
5. 公开报价下，$0.60/1M 输出 token 的盈亏平衡吞吐约 1,287–3,736 tok/s（spot→on-demand）；3,000 tok/s 下所需利用率 42.9%–124.5%。

## 7. 尚待验证

- 知识注入是否稳定挤出工具使用；需要重复采样与提示词对照。
- 知识能否迁移到新题，而不是命中相似数字；需要更大题库与盲评。
- DeepSeek flash 的真实硬件/吞吐/利用率；当前模型-硬件映射 UNKNOWN。
- API 报价与成交价、GPU 租金与采购成本、benchmark 与生产利用率的差距。
- 4B 本地模型的能力上限；更强模型是否能把“正确公式句”执行成“正确数字”。

## 8. 复用规则

1. 新题先跑 A/B/C，再用独立 rubric 评分；不要只看自动数值命中。
2. 知识记录必须带 scope、errors、counterexamples、uncertainty；禁止把单公司经验写成普遍规律。
3. 知识包只提供方法，不提供答案；检索命中后仍要检查是否与题目指标匹配。
4. 任何 AI 原生价格/benchmark 必须记录 URL、访问日、证据等级；报价 ≠ 成本。
5. 生产注入默认关闭；开启时只影响 system prompt，不改工具/权威字段。
6. 新案例先写“不能推出什么”，再写结论。
