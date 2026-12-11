<div align="center">

# FlowCredit

**AI-native Economic Research Agent**

### Make AI Economics Verifiable.

理解 AI 经济活动如何转化为收入、成本、现金流与风险。

[English](README.en.md) · [快速开始](#quick-start) · [文档导航](docs/README.md) · [Finch 接入](docs/finch/RESEARCH-CONTRACT.md)

</div>

---

## 🎯 为什么是 FlowCredit？

AI 企业消耗 Token、采购 GPU、签订算力合同并创造收入。但算力活动的增长是否创造了可持续的经济价值？收入是否变成现金？扩张究竟改善了经营，还是增加了未来的支付压力？

FlowCredit 从经营问题出发，连接公开披露、用户经营数据、确定性计算和研究假设。它的目标不是给出一个漂亮的评分，而是让每个重要判断都能被复查、被质疑，并随着新证据更新。

面向 AI 推理服务商、GPU 云、算力运营商的研究者与分析师，以及需要核对经营数据的团队。当前为研究与 External Alpha 软件，不是自动投资或授信决策系统。

## 🧠 能力地图

| 能力 | 解决的问题 | 入口 |
| --- | --- | --- |
| **经营研究** | 收入变化、回款质量、算力承诺与现金压力 | [Research API](docs/finch/RESEARCH-CONTRACT.md) |
| **公开公司研究** | 财务、资本结构、承诺、治理事件与证据缺口 | [工作流](docs/workflows.md) |
| **信用风险评估** | 基于经营输入生成 TAI、CCI、等级及缺失项 | [模型卡](docs/model-card.md) |
| **历史量化研究** | 时点面板、因子诊断、Merton DD 基准、回放与校准 | [工作流](docs/workflows.md) |
| **预测与证据复核** | 对已有预测判分，保留失败及不可验证记录 | [预测裁判](docs/workflows.md) |
| **独立量化实验** | 信号、风险守卫、含成本回测与策略裁决 | [Quant](quant/README.md) |

公开数据无法替代企业内部 Token、GPU、客户与回款账簿；缺失数据不等于零。

### 三笔经营账

| 经营链路 | 核心计算 |
| --- | --- |
| 用量 → 收入 | 同客户、同计价单位的数量与净单价变化，区分组合变化 |
| 账单 → 回款 | 固定账单集合、到期日及截止日前实际收款 |
| 算力承诺 → 经营压力 | 容量、固定承诺、单价、变动成本与付款日期 |

经营账簿金额采用 **USD 整数分**。研究报告区分公开披露、用户材料、可能的解释与待补证据。

## ⚙️ 系统如何工作

```text
经营问题 / 对话 / 结构化数据
            |
       请求与意图路由
            |
   +--------+--------+
   |                 |
经营研究 API     Agent / 固定工作流
   |                 |
   +----- 领域工具与确定性计算 -----+
                 |
    来源、指标、假设、证据缺口
                 |
         解释 / 复核 / 后续研究
```

- **Model**：经授权选择工具、组织解释或选择下一项补证；不生成权威评分。
- **Runtime**：有界工具循环、会话、超时、降级及固定工作流。
- **Evidence**：公开申报与用户材料分别标记；资料不足时保留未知。
- **Authority**：经营账簿数字和 TAI、CCI、风险等级由确定性代码产出；Quant 独立运行，模型不能自行晋升研究规则。

这是一张概念图：独立经营研究 API 与 Agent/工作流在当前版本并非同一自由规划循环。

<a id="quick-start"></a>
## 🚀 快速开始

需要 Node.js **22.19+（22 系列）或 24+**。

```bash
git clone https://github.com/Anhao1314/flowcredit.git
cd flowcredit/agent
npm ci
npm start
```

打开 [本地对话页面](http://127.0.0.1:8787/chat)。在另一终端、同一 `agent/` 目录下发送研究样例：

```bash
curl http://127.0.0.1:8787/api/v1/research \
  -H 'Content-Type: application/json' \
  --data-binary @contracts/finch-research-test-input.json
```

本地确定性路径无需模型密钥；公开资料查询仍可能需要网络。公共部署必须配置 Bearer 认证，不应直接暴露本地服务。

| 入口 | 用途 |
| --- | --- |
| `/chat` | 浏览器研究界面 |
| `POST /api/v1/research` | 经营问题与账簿研究 |
| `POST /api/v1/agent/ask` | 有界 Agent 问答 |
| `GET /api/v1/workflows` | 发现 6 个固定工作流 |
| `POST /api/v1/assess` | 结构化信用评估 |

持续研究使用私有随机 UUID `researchId` 和上一版本号；设置 `FC_RESEARCH_HISTORY_DIR` 后可跨重启恢复。当前为单写入进程，每项研究最多 20 个快照。详见 [API](docs/public-api-v1.md)。

## 🔬 实验与证据

合成案例：先提供六月可见材料，再揭示七月回款，最后重放六月输入。

| 核对内容 | 六月末 | 七月末 |
| --- | ---: | ---: |
| 已逾期未收 | USD 400 | USD 0 |
| 未到期未收 | USD 900 | USD 0 |
| GPU 预付款是否解释现金压力 | 待核实 | 待核实 |

原研究记录的 7 项检查通过（包括旧输入重放）；数据为 `SYNTHETIC`，真实用户评测为 `REAL_USER_NOT_RUN`。

```bash
# 在 agent/ 下执行；离线评测不代表在线模型效果
npm test
npm run test:quant
npm run test:finch-research
npm run eval:agent
npm run eval:research -- --out /tmp/flowcredit-research-acceptance.json
```

| 验证层面 | 证据与边界 |
| --- | --- |
| 工程 | [CI](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml) 记录回归、合约及离线评测 |
| Agent | [评测说明](agent/eval/README.md)：确定性与脚本模型测试，不等同真实模型质量 |
| 信用预测 | [模型卡](docs/model-card.md)：事件稀疏、幸存者偏差、评分校准尚未成立 |
| 用户价值 | 分析师对照、节省工时与判断改善仍待测量 |

## 🔌 Finch 与 API

经营研究采用独立契约：`POST /api/v1/research`，结果位于 `data.answer` 与结构化字段；Schema 可由 `GET /api/v1/research/schema` 发现。支持私密 Bearer 配置、幂等重试及研究历史查询。

[研究接入指南](docs/finch/RESEARCH-CONTRACT.md) · [输入 Schema](agent/contracts/finch-research-input.schema.json) · [输出 Schema](agent/contracts/finch-research-output.schema.json) · [合成响应](agent/contracts/finch-research-test-output.example.json)

经营研究契约已有源码级测试。新版部署、Finch listing 切换及真实平台调用未在本仓库基线获得验收证明；与既有信用风险契约分开处理。

## 📂 仓库导航

| 路径 | 职责 |
| --- | --- |
| [agent/src/](agent/src) | 经营研究、风险引擎、连接器、Agent 与工作流 |
| [agent/core/](agent/core/README.md) | 模型网关、工具注册、会话、运行记录与检查点 |
| [agent/console/](agent/console) | 对话与研究界面 |
| [agent/contracts/](agent/contracts/README.md) | API Schema 与样例 |
| [agent/eval/](agent/eval/README.md) · [agent/test/](agent/test) | 离线评测、验收、回归测试 |
| [quant/](quant/README.md) | 独立确定性量化研究 |
| [docs/](docs/README.md) | 技术说明、Finch、研究边界、部署及历史 |

## 🧭 研究原则

**让证据决定判断，让新证据改变判断。** 不把工程测试通过等同于经济预测成立，不把用户提交的材料等同于独立验证，不把风险等级解释为违约概率。

FlowCredit 不提供法定审计意见、自动授信、违约概率、预期损失或自动交易。研究结论不构成投资建议。

---

<div align="center">

**Make AI Economics Verifiable.**

[MIT License](LICENSE) · [贡献指南](CONTRIBUTING.md) · [安全政策](SECURITY.md)

</div>
