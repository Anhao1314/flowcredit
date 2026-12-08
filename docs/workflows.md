# FlowCredit 工作流（Workflow v0.1）

**日期**：2026-12-08  
**目标**：把 FlowCredit 从“单轮问答”包装成 **工具集 + 冻结工作流 + 对话框/API 入口**，所有能力在一个对话框内完成。

> 工作流不是自由 Agent。步骤写死在 `agent/src/workflows/*.js`，只调用已有确定性工具；LLM 只能选择与解释，不能改步骤、不能写权威字段。

## 1. 已注册工作流

| id | 名称 | 步骤 | 输出 |
|---|---|---|---|
| `company-quick-assessment` | 公司快速评估 | `assess_public_company` → `validate_draft` | 公开 facts + 资本结构 overlay + 仍缺 ≤3 项经营字段 |
| `public-company-deep-dive` | 公开公司深挖 | `assess_public_company` → `validate_draft` → `fetch_public_commitments` → `query_governance_events` | 财务/资本结构 + 承诺/流动性 + 治理事件，逐项披露失败 |
| `full-credit-assessment` | 完整信用评估 | `assess_prompt` 或 `validate_draft` + `assess_draft` | TAI/CCI/grade/decision + 缺口 + 指纹 |
| `quant-research` | 量化研究裁决 | `build_research_panel` → `factor_report`（含因子诊断）→ `build_scoring_model` → `replay_report` → `calibration_report` | 面板、因子诊断（IC、多重检验校正、逐期 DD 缺口/原因、代理标签 DD 伴随 Δ\|IC\|）、评分草案、回放、校准 |
| `prediction-referee` | 预测裁判 | `check_predictions` | PASS/FAIL/PENDING/UNVERIFIABLE；FAIL 永久记录 |
| `data-health` | 数据健康检查 | `build_research_panel` | 公司/观测/季度覆盖、DD 覆盖、标签覆盖、价格失败、特征缺口 |

注册表：`agent/src/workflows/index.js`。

## 2. 对话入口

- 公网页面：点「能力」或按 `/`，选“工作流”里的模板，直接填入输入框并发送。
- 自然语言也会路由到同一工作流：
  - `评估 CoreWeave` → `company-quick-assessment`
  - `深挖 CoreWeave` → `public-company-deep-dive`
  - 粘贴经营数据 → `full-credit-assessment`（会话评估路径）
  - `跑一下量化研究` → `quant-research`
  - `我们写的预测判分了吗` → `prediction-referee`（会话预测路径）
  - `检查研究面板的数据覆盖` → `data-health`

## 3. API

### 列出工作流（公开）

```bash
curl -s https://<domain>/api/v1/workflows
```

返回 `data.workflows[]`，每项包含 `id/title/description/inputSchema`。

### 执行工作流（Bearer）

```bash
curl -s -X POST https://<domain>/api/v1/workflows/company-quick-assessment \
  -H "Authorization: Bearer $FLOWCREDIT_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"company":"CoreWeave"}'
```

```bash
curl -s -X POST https://<domain>/api/v1/workflows/public-company-deep-dive \
  -H "Authorization: Bearer $FLOWCREDIT_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"company":"CRWV"}'
```

```bash
curl -s -X POST https://<domain>/api/v1/workflows/full-credit-assessment \
  -H "Authorization: Bearer $FLOWCREDIT_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"prompt":"月收入 100000 美元，回款率 96%，付费客户 168 家"}'
```

```bash
curl -s -X POST https://<domain>/api/v1/workflows/quant-research \
  -H "Authorization: Bearer $FLOWCREDIT_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"periods":24}'
```

```bash
curl -s -X POST https://<domain>/api/v1/workflows/prediction-referee \
  -H "Authorization: Bearer $FLOWCREDIT_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"ticker":"ANT"}'
```

```bash
curl -s -X POST https://<domain>/api/v1/workflows/data-health \
  -H "Authorization: Bearer $FLOWCREDIT_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"periods":24}'
```

错误：

- 未知工作流：`404 WORKFLOW_NOT_FOUND`
- 输入不合法：`400 INVALID_INPUT`
- 工具失败：`502`，逐项在 `data.steps` / `data.message` 披露

## 4. 治理边界

- 工作流不评分、不写 TAI/CCI/grade/decision；这些只来自确定性引擎。
- 不输出 PD / 预期损失 / 信用额度 / 批准结论。
- 公开数据与经营数据分开：SEC/HKEX/价格是公开源；token/GPU/回款/客户集中度必须用户提供。
- 标签是市场代理时必须标注“不是信用事件”；小样本回放/校准不是预测有效性证明。
- 搜索/研究结果只读；工作流不会自动晋升模型或修改权重。
- 因子诊断只转录 `factor_report` 已算结果：`significantAdjusted=false` 的因子不能称为显著；`incrementalAbsIcVsDd` 是同一批样本的绝对 IC 差，不是增量检验。事件标签稀疏时，`proxyCompanion` 用市场代理标签单独计算 DD 基准/Δ，必须标注“不是主证据”，不能与主标签 IC 混用。
- 公开 SEC 面板不含 Token/GPU/回款/客户字段，对应引擎分量在诊断里明确列为“不可算”，不用 0 或估算值填充。

## 5. 测试

```bash
cd agent
node --test test/workflows.test.js test/workflows-api.test.js test/finch-intents.test.js
```

当前全量：**395 agent tests + 164 quant tests**。
