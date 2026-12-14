<p align="center">
  <img src=".github/assets/flowcredit.svg" width="100%" alt="FlowCredit · 合成案例中可计费收入从 10 美元增至 18 美元，用量贡献 5 美元，价格贡献 3 美元。" />
</p>

<p align="center">
  <strong>AI 经济研究智能体 · 从算力用量追到收入、成本与回款</strong>
</p>

<p align="center">
  <a href="README.en.md">English</a> · <a href="#quick-start">快速开始</a> · <a href="#research">研究记录</a> · <a href="docs/README.md">文档</a> · <a href="#release-status">Finch</a>
</p>

## 收入涨了 80%，钱收回来了吗？

一家虚构的推理服务商在 8 月卖出 10 个 GPU 小时，每小时 1 美元。9 月卖出 15 个，每小时 1.20 美元。可计费收入从 **10 美元增至 18 美元**。其中多少变成了现金？

FlowCredit 把这个问题拆成三笔可以分别核对的账。

| 经营问题 | 根据样例复算 | 可以得出的判断 |
| --- | --- | --- |
| 增长从哪来？ | 新增 5 小时 × 原价 1 美元，另有 15 小时 × 涨价 0.20 美元 | 用量贡献 **5 美元**，提价贡献 **3 美元** |
| 到期款收了多少？ | 截至 9 月 30 日，已提交的到期账单为 10 美元，收到 4 美元 | 该笔回款率 **40%**，仍有 **6 美元**逾期 |
| 签约量够覆盖算力承诺吗？ | 每小时扣除变动成本后剩 1 美元，固定承诺 50 美元，已签 35 小时 | 还差 **15 小时**才能覆盖承诺 |

**这笔账单的回款率，能代表全部收入吗？** 样例没有把 18 美元可计费收入逐笔对应到发票和收款记录，因此只能给出 `partial-analysis`。下一步要补齐开票明细、账期和收款分配记录。

[查看合成输入](agent/contracts/finch-research-test-input.json) · [核对完整回答](agent/contracts/finch-research-test-output.example.json) · [检查响应结构](agent/contracts/finch-research-output.schema.json)

<a id="quick-start"></a>

## 在本机复现这次研究

使用 Node.js 22.19+（22 系列）或 24+。样例已设置 `modelConsent: false`，无需模型密钥。

```bash
git clone https://github.com/Anhao1314/flowcredit.git
cd flowcredit/agent
npm ci
npm start
```

打开[研究工作台](http://127.0.0.1:8787/chat)。要复现上面的数字，请另开终端，进入 `flowcredit/agent/` 后提交样例。

```bash
curl http://127.0.0.1:8787/api/v1/research \
  -H 'Content-Type: application/json' \
  --data-binary @contracts/finch-research-test-input.json
```

先看 `data.status` 和 `data.answer`，再用 `data.operatingLedgers` 复核计算，查看 `data.nextEvidence` 了解还缺哪些材料。这个请求用于本地开发服务。

<details>
<summary>开发者自检</summary>

```bash
npm run check
npm run validate:public-api
npm run validate:finch-contract
npm run test:quant
npm run eval:research -- --out "$(mktemp -d)/acceptance.json"
```

</details>

## 研究结论如何形成

1. **核对口径。** [证据连接器](agent/src/connectors/) 区分公开披露与用户提交的材料。先核对主体、期间和单位，缺失值保留为未知。
2. **复算账簿。** [经营研究接口](agent/contracts/README.md) 输出账簿、假设和证据缺口。计算可以复核，公式和分母仍需单独检查。
3. **检查替代解释。** 核对未到期账单和逾期未收余额，判断回款缺口是否可能来自账期。模型参与研究需要明确授权，版本化规则保留裁决权。

<a id="research"></a>

## 研究记录

| 实验 | 研究问题 |
| --- | --- |
| [01 · CoreWeave](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery01/REPORT.md) | 哪些经营指标能回到原始披露，逐项复算？ |
| [02 · 资本与现金流](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery02/REPORT.md) | 跨企业比较资本投入和现金缺口时，哪些口径容易重复计算？ |
| [03 · 推理单位经济](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery03/REPORT.md) | 给模型补充经济知识后，它能选对公式吗？ |

在 [D03 的情景计算](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/eval/discovery03/case/README.md) 中，假设每百万输出 Token 收入 0.60 美元，每 GPU 小时租金 4.39 美元，仅覆盖租金就需要平均每秒约 **2,032 个输出 Token**。这一估算排除了其他成本，无法反推供应商实际利润。

D03 的八题实验中，补充知识后公式选择得分略升，成本也上升，仍有公式选错。样本不足以证明 Agent 带来了稳定的研究收益。

<a id="release-status"></a>

## Finch 与版本说明

以上命令对应 `main`。Finch r2 的[候选版本](https://github.com/Anhao1314/flowcredit/tree/a5343940b80b4a7d909bf4423635055abb4f0979) 使用独立的单轮文本接口。2026-12-11 的[维护记录](docs/README.md)记载了提交审核的进度，当前市场上架状态未核实。请勿发送敏感材料。

[Composer contract](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/docs/finch/COMPOSER-CONTRACT.md) · [Input](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/contracts/finch-chat-input.schema.json) · [Output](https://github.com/Anhao1314/flowcredit/blob/a5343940b80b4a7d909bf4423635055abb4f0979/agent/contracts/finch-chat-output.schema.json) · [Finch](https://www.finchtech.ai/zh-Hans/market/chips/agent-e96e9a01-50aa-4686-bd0e-1aa9cdfcf967)

## 源码与贡献

- **Agent** · [业务逻辑](agent/src/README.md) · [Core](agent/core/README.md) · [Console](agent/console/README.md) · [API](agent/contracts/README.md)
- **研究** · [研究材料](agent/research/README.md) · [评测](agent/eval/README.md) · [测试](agent/test/README.md) · [Quant](quant/README.md)
- **工程** · [部署](deploy/README.md) · [CI](https://github.com/Anhao1314/flowcredit/actions/workflows/ci.yml) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT](LICENSE)

> FlowCredit 用于研究与复核。独立 Quant 实验与 Finch 服务分开维护。项目不提供投资建议、法定审计意见、自动授信或违约概率。
