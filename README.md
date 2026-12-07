<div align="center">

# FlowCredit

### 看懂一家 AI 算力公司的生意

**Make AI Economics Verifiable.**

从一个经营问题开始，把算力、收入和回款连起来，形成可以复算、可以补证、可以随新材料更新的判断。

[English](README.en.md) · [快速开始](#快速开始) · [Finch 接入](docs/finch/RESEARCH-CONTRACT.md) · [API 文档](docs/public-api-v1.md)

[![CI](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml/badge.svg)](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

</div>

---

## 收入增长了，现金为什么更紧？

可能是新客户的账单还没到期，也可能是老客户逾期，或者新签的 GPU 长约先占用了现金。

FlowCredit 围绕这样的经营问题工作。它读取指定报告期的公开披露，接收经营账簿，计算各项变化，比较可能的解释，再提出最值得补充的一份材料。分析师可以带着下个月的数据继续研究，查看上一次的判断发生了什么变化。

适合研究 AI 推理服务商、GPU 云和算力运营商的分析师，以及整理经营材料、核对账单与回款的团队。

## 三笔账，把经营变化算清楚

| 经营链路 | 能回答的问题 | 计算依据 |
| --- | --- | --- |
| **用量 → 收入** | 增长来自用量、价格，还是客户与计价组合变化？ | 两期同客户、同计价单位的数量与净单价 |
| **账单 → 回款** | 到期账单收回多少？哪些还未到期，哪些已经逾期？ | 固定账单集合、到期日、截止日前的实际收款 |
| **算力承诺 → 经营压力** | 已签需求能覆盖采购承诺吗？盈亏平衡需要多少工时？ | 容量、固定承诺、单价、变动成本与付款日 |

所有金额使用 **USD 整数分**计算。模型在授权后可以选择下一项补证，账簿数字和假设状态由确定性代码生成。

## 一次研究会得到什么

- **当前判断**及其依据，标明公开披露与用户提交材料的来源。
- **可能的经营解释**，说明哪些获得支持、哪些被削弱、哪些仍待核实。
- **一项下一步补证**，用来区分仍然说得通的解释。
- **跨期对照**，保存历史判断，并核对同一批账单后来有没有收到钱。

### 一个可重放的合成案例

仓库内置了六月到七月的两期验收。先只提供六月可见的材料，再揭示七月回款，最后重放六月输入。

| 核对内容 | 六月末 | 七月末 |
| --- | --- | --- |
| 提交账单中的逾期未收 | USD 400 | USD 0 |
| 提交账单中的未到期未收 | USD 900 | USD 0 |
| 原来两张账单的结果 | 部分收款或尚未到期 | 均已收清 |
| GPU 预付款是否解释现金压力 | 待核实 | 待核实 |

该实验的 **7 项检查通过**，包括旧输入重放一致。数据明确标记为 `SYNTHETIC`，真实用户效益为 `REAL_USER_NOT_RUN`。材料补齐到哪一步，判断就推进到哪一步。

## 快速开始

需要 Node.js **22.19+（22 系列）或 24+**。

```bash
git clone https://github.com/Anhao1314/flowcredit.git
cd flowcredit/agent
npm ci
npm start
```

打开 [本地研究页面](http://127.0.0.1:8787/chat)，填写公司、报告期末和经营问题。经营账簿可以通过表单中的 JSON 输入补充；可运行的样例位于 [Finch 研究请求](agent/contracts/finch-research-test-input.json)。

```bash
curl http://127.0.0.1:8787/api/v1/research \
  -H 'Content-Type: application/json' \
  --data-binary @contracts/finch-research-test-input.json
```

本地确定性研究可以在没有模型密钥时运行。公开部署需要配置 Bearer 认证。第三方数据源不可用时，报告会保留缺口并请求补证。

## 连续跟踪一家企业

每个研究问题使用一个私有随机 UUID 作为 `researchId`。后续提交沿用公司与问题，指定新的报告期和上次返回的版本号。

配置 `FC_RESEARCH_HISTORY_DIR` 后，研究快照可以跨服务重启恢复。页面提供“载入上次研究”和“新建研究”。每次提交保存新的判断、解释和待补条件，并保留旧版本。当前持久化适用于**单写入进程**，每项研究最多 20 个快照。

账簿按期完整提交。同一张账单的客户、日期和金额一致时，系统才会比较其后续回款。版本冲突、超时和响应过大均在新版本保存前检查。

[持续研究契约与字段说明](docs/public-api-v1.md)

## 在 Finch 上调用

新版经营研究有独立的输入、输出 Schema。

| 配置 | 内容 |
| --- | --- |
| 调用 | `POST /api/v1/research` |
| 结果 | `data.answer` 与结构化研究字段 |
| 认证 | 私密配置的 Bearer 凭据 |
| 契约发现 | `GET /api/v1/research/schema` |
| 持久化历史 | `GET /api/v1/research/{researchId}` |
| 重试 | `Idempotency-Key`，相同请求重放原结果 |

[接入指南](docs/finch/RESEARCH-CONTRACT.md) · [输入 Schema](agent/contracts/finch-research-input.schema.json) · [输出 Schema](agent/contracts/finch-research-output.schema.json) · [响应样例](agent/contracts/finch-research-test-output.example.json)

**源码适配已通过测试。新版服务部署、Finch 上架配置切换和平台真实调用仍待验收。** 托管浏览器界面还需配置认证网关。

## 已验证与仍待验证

| 层面 | 当前证据 |
| --- | --- |
| 工程回归 | 改革合并时 CI 通过 333 项 Agent 测试、164 项量化测试 |
| Finch 研究契约 | 6 项专项测试，覆盖认证、Schema、跨期版本和幂等重试 |
| 持续研究 | 合成两期材料揭示与回放，7 项检查 |
| 真实业务效果 | 独立分析师对照、节省工时和判断改善尚未测量 |
| 风险评分 | 专家规则与稀疏历史标签，预测能力仍待验证 |

上传账簿的真实性、完整性与主体归属仍需核对。公开集团财务的范围可能无法解释单项推理业务。历史数据的可用时点、事件覆盖和模型适用范围见 [模型卡](docs/model-card.md)。

```bash
npm test
npm run test:quant
npm run test:finch-research
npm run eval:research -- --out /tmp/flowcredit-research-acceptance.json
```

## 代码与研究

| 路径 | 内容 |
| --- | --- |
| [agent/src](agent/src) | 经营研究、账簿计算、研究历史与信用风险评估 |
| [agent/console](agent/console) | 本地研究与信用评估页面 |
| [agent/contracts](agent/contracts) | 机器可读契约与合成请求样例 |
| [agent/eval](agent/eval) | 离线评测与跨期研究验收 |
| [agent/core](agent/core) | 工具注册、模型网关、会话与检查点 |
| [quant](quant/README.md) | 独立的确定性量化研究栈 |
| [docs](docs) | API、Finch、模型边界与部署说明 |

已有信用风险 API 继续提供 TAI、CCI、风险等级及证据缺口。Quant 保留信号、成本回测和策略裁决的独立研究流程。

FlowCredit 起于数字金融与 Web3 探索，持续围绕 AI 经营活动如何转化为经济价值展开。

[MIT License](LICENSE)
