# AGENTS.md — FlowCredit 协作规范

适用于整个仓库。目标是 **Make AI Economics Verifiable.** FlowCredit 是 AI-native Economic Research Agent：以经营问题、来源证据与确定性计算为基础，研究 AI 经济活动、现金流与风险。本文是当前协作入口；[早期静态演示站规范](docs/archive/legacy-static-site-guidelines.md) 仅供历史追溯，不再指导当前源码。

## 1. 先确认任务与真实基线

- 先读 [README](README.md)、[文档索引](docs/README.md)，核对实际分支、commit、工作区和相关源码。不要把历史交接、聊天记录或测试数量当作当前状态。
- 先明确用户问题、资源、授权与验收；优先复用现有能力，以最小可证伪实验检验假设。允许反驳预设方案、保留失败及停止。
- 文档整理不等于架构重构；移动源码前必须核对 imports、运行时加载路径、测试 glob、Docker COPY、CI 和公开契约。

## 2. 目录与依赖

| 路径 | 职责 |
| --- | --- |
| [agent/src](agent/src/README.md) | 经营研究、信用评估、连接器、Agent/LLM 与固定工作流 |
| [agent/core](agent/core/README.md) | 零业务共享基础设施；不反向依赖产品，不持有领域权威 |
| [agent/research](agent/research/README.md) | 版本化研究输入、信用/治理事件、预测账本、意图评估集 |
| [agent/contracts](agent/contracts/README.md) | 稳定 API、Finch Schema 与样例 |
| [agent/eval](agent/eval/README.md) · [agent/test](agent/test/README.md) | 离线实验与回归验证 |
| [agent/console](agent/console/README.md) | 浏览器界面 |
| [agent/scripts](agent/scripts/README.md) | 工程验证、手动诊断及配置工具 |
| [quant](quant/README.md) | 独立量化研究；遵守现有隔离规则 |
| [deploy](deploy/README.md) · [docs](docs/README.md) | 部署配置、规范、历史资料 |

`agent/core` 不依赖 `agent/src` 或 Quant 业务；Quant 不导入 `agent/src`，以 `npm run check:quant` 及其实际规则为准。

## 3. 不可弱化的权威边界

- LLM 只能在明确授权下执行编排、证据请求、解释等受控任务；不写 TAI、CCI、等级、decision 等权威结果，不编造账簿数字。固定工作流不是自由规划器，步骤与工具以注册表为准。
- 不生成违约概率、预期损失、信用额度、自动批准结论或股价/市值预测；不提供法定审计意见。Agent 不拥有真实资金交易或下单权限；paper/testnet 不等于实盘。
- 公开来源与用户申报分离；缺失、冲突、范围不一致或不可验证的证据必须明确，不把缺失当零、不擅自插值、不把上传当独立验证。研究期与资料可用时点必须区分。
- 版本化规则、阈值、权重、标签模式及 Schema 的改动需有理由、相应版本/兼容性审查、基线重算和人工评审。历史预测 FAIL、冻结案例、负结果与原始实验工件不可为了通过验收而改写。
- 保持既有鉴权、幂等、超时、预算、授权及降级边界；不得删除或弱化文件头部已有的硬约束。
- 风险评估、经营研究、脚本模型测试、真实模型效果、真实用户价值及部署验收是不同证据层，不得互相替代。

## 4. 安全、资源与发布

- 不读取、打印、提交或擅自修改真实根目录 `.env`、凭证、私有客户数据、会话和日志；只查看公开配置模板。真实配置由维护者在仓库外或已忽略的本地环境管理。
- 付费模型调用、大规模数据下载、真实资金、权限变化、生产部署、Finch listing 切换、破坏性操作与冻结证据变更需要明确的独立授权。开发任务不自动包含发布授权。
- 使用普通提交和 fast-forward；禁止 force push、force-with-lease、远端历史改写，冲突时停止并报告。正式 release/tag 需要独立确认和完整 release gate；不移动历史 tag。
- 用户授权的普通文档提交不等同发布新版本。历史环境路径、平台状态与测试数不得无验证地当作当前事实。

## 5. 验收

Node.js 版本以 [agent/package.json](agent/package.json) 为准（22.19+ 的 22 系列或 24+）。从 `agent/` 运行：

```bash
npm ci
npm run check
npm run validate:public-api
npm run validate:finch-contract
npm run test:finch-research
npm run eval:research -- --out /tmp/flowcredit-research-acceptance.json
npm run check:quant
npm run test:quant
```

按任务选择最相关的测试；发布另走 `npm run verify:release` 与现有 CI。测试和构建可能生成工件，提交前检查 diff，不混入无关变动。离线验收无需付费 API；在线模型、实时数据与用户评测必须单列结果。未运行、受阻或未证明的项目明确标注。

交付必须记录基线、改动文件、验证结果、未验证边界，以及是否发生部署或平台配置变化。
