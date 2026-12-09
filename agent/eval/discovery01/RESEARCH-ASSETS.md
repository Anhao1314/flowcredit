# Discovery 01 · 研究资产索引

**研究时点**：2026-12-09  
**原则**：知识积累产生于真实研究活动；不建新知识库基础设施。

## 1. 原始资料与来源

| 资产 | 位置 | 来源 | 许可/使用 |
|---|---|---|---|
| CoreWeave XBRL companyfacts | `coreweave-facts.json` | `https://data.sec.gov/api/xbrl/companyfacts/CIK0001769628.json` | 美国联邦政府公开数据；SEC 使用条款 |
| CoreWeave 10-Q 原文 | URL 记录于 `coreweave-research.json.qualitative.filing` | accession `0001769628-26-000465` | 同上 |
| 02C/02D 实验记录 | `../reform02c/*.json`、`../reform02d/*.json` | 项目自产 | 可自由使用 |
| 计算回归 | `calc-regression.json` | 项目自产 | 可自由使用 |
| 事实核对 | `audit-facts.json` | 30 条记录事实 vs SEC 原始 companyfacts（30/30 match） | 项目自产 + SEC 公开数据 |
| Agent 效率数据 | `agent-efficiency.json` + `research/agent-e-efficiency.md` | 02C/02D 运行记录，去重后 40 行 / 176,552 token | 项目自产 |

## 2. 经济变量与定义

| 变量 | 定义 | 口径 |
|---|---|---|
| Revenue | SEC `RevenueFromContractWithCustomerExcludingAssessedTax` | Q3 与 9M，2026 与 2025 |
| Gross margin | (Revenue − CostOfGoodsAndServicesSold) / Revenue | 会计毛利，不是经济毛利 |
| Operating margin | OperatingIncomeLoss / Revenue | 未扣利息与税 |
| Net margin | NetIncomeLoss / Revenue | 含利息与税 |
| Interest coverage | OperatingIncomeLoss / InterestExpenseDebt | 不是 EBITDA/利息 |
| OCF | NetCashProvidedByUsedInOperatingActivities | 9M |
| Capex | PaymentsToAcquirePropertyPlantAndEquipment | 9M |
| FCF（本报告口径） | OCF − Capex | 不是 FCFF；未扣租赁本金 |
| Debt + leases | DebtInstrumentCarryingAmount + OperatingLeaseLiability + FinanceLeaseLiability | 资产负债表口径 |
| Net debt | Debt + leases − cash − restricted cash | 不是到期表 |
| RPO | RevenueRemainingPerformanceObligation | 合同额，不是现金 |
| Deferred revenue | ContractWithCustomerLiability | 预收，不是自由现金 |
| D&A | 现金流量表“Depreciation and amortization” | 9M 值从 10-Q 转录，非 XBRL 单值 |

## 3. 计算公式与输入

全部记录在 `coreweave-research.json.calculations[]`：每条含 `id`、`formula`（变量名）、`inputs`（实际值）、`value`、`unit`、`note`。

## 4. 研究假设

- H1：收入增长伴随经营现金流同步改善（现金自支持）。
- H2：收入增长以资本开支为代价，FCF 为负（资本消耗型）。
- H3：增长伴随利润率/利息覆盖恶化（单位经济恶化）。

## 5. 支持与反对证据

| 假设 | 支持 | 反对 |
|---|---|---|
| H1 | 9M OCF +276%，RPO $132.3B，98% take-or-pay | OCF 只覆盖 Capex 23.9% |
| H2 | FCF −$17.9B，Capex/OCF 4.18x | 若资产寿命长、RPO 毛利高，负 FCF 可能是投资期特征 |
| H3 | 毛利率 73.0%→67.7%，净利率 −8.1%→−19.4%，利息覆盖 0.27x | 营业利润率 3.8%→5.7%，规模效应部分存在 |

## 6. 已成立结论

1. 收入增长真实，且合同支撑强（98% committed，RPO 多年）。
2. 增长尚未转化为自由现金流（9M FCF −$17.9B）。
3. 会计利润被 D&A（53.3% 收入）和净利息（35.9% OCF）压缩。
4. 杠杆高（Debt+leases/Equity 16.6x），估计未来 12 个月到期本金是现金的 1.67x；XBRL “NextTwelveMonths” 标签与披露表不一致，已改用年度表估算。

## 7. 尚待验证的问题

- Capex 形成的资产回报率是否高于资本成本（需要 GPU 利用率、资产寿命、单位成本）。
- RPO 的合同毛利率与违约条款。
- 客户集中度（30%+24%）对应的信用风险。
- 其他 AI 基础设施公司是否呈现同样的“增长—负 FCF—高杠杆”模式。

## 8. 下一次研究如何继续

1. 读取本索引与 `coreweave-case.md`；
2. 用 `coreweave-research.mjs` 复算；
3. 如需新期间，追加 SEC accession，不改旧 facts；
4. 如需新公司，复制脚本并保留同样的 facts/calculations 结构；
5. 不把本次解释当作已验证结论，只当作待检验假设。

## 9. 后续（Discovery 02）

- 口径纠偏：`../discovery02/audit-d01.json`（11 条 findings；RPO 年限、受限现金、债务/租赁重复、非现金资本投入）。
- 三家扩展：`../discovery02/companies.json`、`../discovery02/scenarios.json`。
- 假设与反例：`../discovery02/research/hypotheses.md`。
- 本索引的 CoreWeave facts 与 46 条计算保持不变；Discovery 02 只追加更正视图，不改写旧记录。
