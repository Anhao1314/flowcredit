# FlowCredit Documentation

[中文首页](../README.md) · [English](../README.en.md)

本页按使用目的组织文档，而不是按文件的创建时间排列。当前源码入口与历史发布资料分开阅读。此索引按当前远端目录整理；后续以实际代码及 CI 为准。

## 当前阅读路径：Finch r2 与研究候选版

默认分支与生产候选分支不同。以下链接固定到候选提交 [`a534394`](https://github.com/Anhao1314/flowcredit/commit/a5343940b80b4a7d909bf4423635055abb4f0979)，避免将默认分支或历史文档当作生产契约。

| 目标 | 文档 |
| --- | --- |
| Finch r2 接入及运营边界 | [Composer contract](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/docs/finch/COMPOSER-CONTRACT.md) |
| 统一 Agent 接入 | [Unified gateway](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/src/unified-gateway.js)（开发入口，不是 Finch-only 公网路由） |
| 确定性计算 | [Calculation](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/src/calculation.js) |
| 预约预算及容量控制 | [Finch budget](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/src/llm/finch-budget.js) |
| 经济研究 | [Discovery 01](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery01/REPORT.md) · [Discovery 02](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery02/REPORT.md) · [Discovery 03](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery03/REPORT.md) |

2026-12-11 维护者报告 r2 生产技术验收通过并已提交审核；公开上线、付费用户效果与失败补偿机制尚未确认。下方索引对应默认分支，保留既有接口及历史资料。

## 🚀 使用与接入

| 文档 | 用途 |
| --- | --- |
| [Public API v1](public-api-v1.md) | 认证、评估、经营研究、持续研究与错误契约 |
| [Operating research on Finch](finch/RESEARCH-CONTRACT.md) | 独立经营研究接口与平台配置 |
| [Finch composer contract](finch/COMPOSER-CONTRACT.md) | 对话适配契约 |
| [Workflows](workflows.md) | 六条冻结工作流、输入与治理边界 |
| [Contracts](../agent/contracts/README.md) | 信用评估与对话契约说明；研究专用 Schema 见上面的研究接入指南 |

## ⚙️ 架构与开发

| 文档 | 用途 |
| --- | --- |
| [Agent runtime](../agent/README.md) | Agent 服务、LLM 与 Harness 分层 |
| [Shared core](../agent/core/README.md) | 共享基础设施及依赖方向 |
| [Connectors](../agent/src/connectors/README.md) | 数据来源与连接器边界 |
| [Compute knowledge graph](compute-knowledge-graph.md) | 算力知识结构 |
| [Contributing](../CONTRIBUTING.md) | 开发与验证 |
| [AGENTS](../AGENTS.md) | 当前开发协作规范与不可弱化的边界 |
| [源码地图](../agent/src/README.md) | 按领域定位核心文件 |
| [维护脚本](../agent/scripts/README.md) · [前端](../agent/console/README.md) | 验证、诊断与生成文件的职责 |

### Code map

| 子系统 | 首选源码入口 |
| --- | --- |
| HTTP 与对话 | [server.js](../agent/src/server.js)、[chat-pipeline.js](../agent/src/chat-pipeline.js) |
| 经营研究与历史 | [business-research.js](../agent/src/business-research.js)、[research-history.js](../agent/src/research-history.js) |
| 三笔账 | [revenue](../agent/src/revenue-bridge.js)、[collections](../agent/src/collection-bridge.js)、[capacity](../agent/src/capacity-bridge.js) |
| Agent 编排 | [risk-agent.js](../agent/src/harness/risk-agent.js)、[LLM](../agent/src/llm) |
| 权威风险结果 | [risk-core-v021.js](../agent/src/risk-core-v021.js)、[rules-v021.js](../agent/src/rules-v021.js)、[risk-tools.js](../agent/src/risk-tools.js) |
| 固定工作流 | [registry](../agent/src/workflows/index.js) |
| 公司历史研究 | [research modules](../agent/src/research) |
| 独立量化研究 | [quant](../quant/README.md) |

## 🔬 研究、验证与限制

- [研究输入](../agent/research/README.md) · [测试目录](../agent/test/README.md)：版本化记录与回归测试入口。
- [模型卡](model-card.md)：历史信用事件、样本限制、校准与适用边界。
- [风险规则 v0.2.1](flowcredit-rules-v0.2.1.md)：版本化规则。
- [Agent evaluation](../agent/eval/README.md)：离线确定性及脚本模型评测。
- [经营研究验收 runner](../agent/eval/research-acceptance.js)：合成跨期证据揭示与重放。
- [Quant](../quant/README.md)：独立量化研究、数据与裁决。
- [CI](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml)：以具体 commit 对应的实际运行记录为准。

研究 API 不等于完整自主研究 Agent；工程回归不等于真实用户效益，风险等级不等于已校准 PD。

## 🔌 发布与部署

- [部署配置索引](../deploy/README.md)：区分两个 Docker/Railway 构建上下文。
- [部署说明](external-alpha-deployment.md) · [部署清单](public-deployment-checklist.md) · [Railway](railway-deployment.md)
- [既有 Finch 信用评估契约](finch/CONTRACT.md) · [提交材料](finch/SUBMISSION.md) · [测试指南](finch/TESTING.md)
- [发布记录](releases) · [变更日志](../CHANGELOG.md) · [安全政策](../SECURITY.md)

历史平台端点、listing 状态、版本号和测试计数只代表对应文档的记录，不作为当前部署或真实调用证明。经营研究与信用评估契约不可混用。

## 🗃️ 历史资料与探索

[Roadmap](roadmap.md) · [Product proposals](product) · [Pitch](pitch/README.md) · [Archive](archive/README.md)

这些资料保留历史假设、规划与旧版设计，不自动代表当前能力。原始研究工件、版本化规则和契约不因文档整理而移动或重写。
