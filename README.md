<div align="center">

# FlowCredit

### Make AI Economics Verifiable.

**AI 原生经济研究智能体 · AI-native Economic Research Agent**

从 Token 与算力，到收入、成本、利润与现金流。<br>
证据先行 · 确定性计算 · 有边界的智能

[![CI](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-64748b)](LICENSE)
[![Finch r2](https://img.shields.io/badge/Finch_r2-In_review-64748b)](#release-status)

[English](README.en.md) · [快速开始](#quick-start) · [研究记录](#research) · [文档](docs/README.md)

</div>

---

## 01 · Research the economics of AI

AI 企业可以消耗越来越多的 Token、部署越来越多的 GPU，却不一定创造更多利润或可支配现金。FlowCredit 研究这些活动之间的经济关系，而不只是检索财报、生成风险评分或预测股价。

```mermaid
flowchart LR
    A["Token / Usage"] --> B["Compute"]
    B --> C["Revenue & Cost"]
    C --> D["Profit"]
    D --> E["Cash Flow"]
    E --> F["Economic Value"]
```

上图是研究视角，并非已识别的因果模型。规模增长能否转化为价值，需要经营口径、计价单位、合同、成本结构与回款证据共同支持。

| 研究方向 | 典型问题 |
| --- | --- |
| **AI 单位经济** | API 价格、GPU 租金、吞吐和利用率如何影响盈亏平衡？ |
| **企业经营** | 收入增长源于用量、价格还是客户结构变化？ |
| **资本与现金流** | Capex、租赁承诺及营运资本如何影响现金压力？ |
| **风险与证据** | 哪些结论能复算，哪些只是解释，哪些仍缺少证据？ |

## 02 · Intelligence with boundaries

FlowCredit 将模型作为研究协调者，而不是财务事实与权威计算的唯一来源。

| 层级 | 职责 |
| --- | --- |
| 🧠 **Intelligence** | 经明确授权后组织问题、选择工具、解释结果 |
| 🔧 **Runtime** | 有界工具循环、路由、固定工作流及异常处理 |
| 🧮 **Calculation** | 确定性表达式计算、经营账簿、版本化风险规则 |
| 📚 **Evidence** | 区分公开披露、用户材料、推断、缺失及冲突 |
| 🛡️ **Governance** | 生产候选版的认证、预检、持久化预约和容量准入 |

```mermaid
flowchart TD
    Q["Research question"] --> R["Agent / Research API / Workflows"]
    R --> T["Domain tools"]
    T --> E["Evidence & deterministic calculation"]
    E --> O["Answer / limits / next evidence"]
    G["Consent · auth · budget · deadlines"] -.-> R
```

这是跨版本概念架构，不表示全部入口共享同一自由规划循环。确定性算术不能保证选择了正确公式、指标或期间。

<a id="research"></a>
## 03 · Research, not just a demo

保留研究材料、实验代码、负结果与复核记录。Discovery 系列链接固定到发布候选提交。

| 实验 | 研究内容 | 阅读 |
| --- | --- | --- |
| D01 · Economic foundations | CoreWeave 经营研究、事实复算与 Agent 效率 | [报告](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery01/REPORT.md) |
| D02 · Value transmission | 资本投入、现金缺口、跨企业口径及反例 | [报告](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery02/REPORT.md) |
| D03 · Economic cognition | 经济知识注入、公式选择与 AI 单位经济 | [报告](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery03/REPORT.md) |

**一个可复算的条件实验。** D03 使用假设的 $0.60 / 百万输出 Token 和公开 H100 租金，估算盈亏平衡吞吐约 1,287–3,736 Token/s。这是情景计算，不是供应商真实内部成本。[计算材料](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery03/case/README.md)

D03 八题公式选择实验显示知识注入带来小幅得分提升，但成本增加且公式错误依然存在；Agent 增量研究价值尚未建立。

<a id="release-status"></a>
## 04 · Release status

> **Finch r2 · 审核中** (维护者发布记录 · 2026-12-11)
>
> 生产部署、真实 Finch Direct 连接测试及 r2 审核提交已报告完成；新版尚未确认公开上线。

| 代码线 | 状态与用途 |
| --- | --- |
| [main](https://github.com/Anhao1314/flowcredit/tree/main) | 默认开发基线；下方本地启动命令适用此分支 |
| [release/finch-20261211](https://github.com/Anhao1314/flowcredit/tree/a5343940b80b4a7d909bf4423635055abb4f0979) | 冻结生产候选代码 · [`a534394`](https://github.com/Anhao1314/flowcredit/commit/a5343940b80b4a7d909bf4423635055abb4f0979) |

候选版已报告 491/491 离线 Agent 回归通过，并通过真实平台健康、预检、正式调用及契约检查。买方回答正文质量、付费效果与失败补偿机制仍未验证。

[Finch Composer contract](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/docs/finch/COMPOSER-CONTRACT.md) · [Input schema](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/contracts/finch-chat-input.schema.json) · [Output schema](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/contracts/finch-chat-output.schema.json) · [市场入口（审核期间可能不可见）](https://www.finchtech.ai/zh-Hans/market/chips/agent-e96e9a01-50aa-4686-bd0e-1aa9cdfcf967)

Finch 预览为单轮、文本请求，需要明确授权模型处理。生产 HTTP 面与本地开发接口不同；容量有限，请勿提交敏感数据。

<a id="quick-start"></a>
## 05 · Start locally

需要 Node.js **22.19+（22 系列）或 24+**。

```bash
git clone https://github.com/Anhao1314/flowcredit.git
cd flowcredit/agent
npm ci
npm start
```

打开 [本地研究界面](http://127.0.0.1:8787/chat)。另开终端，在 `agent/` 中运行：

```bash
curl http://127.0.0.1:8787/api/v1/research \
  -H 'Content-Type: application/json' \
  --data-binary @contracts/finch-research-test-input.json
```

本地确定性路径无需模型密钥；外部资料检索可能需要网络。示例不针对 Finch-only 生产环境，公网部署需要独立认证和资源边界。

```bash
npm run check
npm run validate:public-api
npm run validate:finch-contract
npm run test:quant
npm run eval:research -- --out /tmp/flowcredit-research-acceptance.json
```

## 06 · Repository map

| 区域 | 入口 |
| --- | --- |
| Agent 业务与运行时 | [agent/src](agent/src/README.md) · [agent/core](agent/core/README.md) |
| 交互与 API | [agent/console](agent/console/README.md) · [agent/contracts](agent/contracts/README.md) |
| 研究与验证 | [agent/research](agent/research/README.md) · [agent/eval](agent/eval/README.md) · [agent/test](agent/test/README.md) |
| 独立 Quant 实验 | [quant](quant/README.md) |
| 工程与发布 | [deploy](deploy/README.md) · [docs](docs/README.md) · [CHANGELOG](CHANGELOG.md) |

独立 Quant、旧版信用评分及历史发布资料保留用于研究追溯，不等于 Finch r2 对外承诺的能力。

---

**Research principle** · 让证据决定判断，让新证据改变判断。

缺失不是零；计算正确不代表公式正确；测试通过不是商业价值成立。FlowCredit 不提供法定审计意见、投资建议、自动授信、违约概率或保证性财务结论。

<div align="center">

[MIT License](LICENSE) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

</div>
