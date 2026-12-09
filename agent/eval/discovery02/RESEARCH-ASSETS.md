# Discovery 02 · 研究资产索引

**研究时点**：2026-12-09  
**原则**：资产来自真实研究活动；不建新知识库基础设施；事实、公式、假设、未知分开存放。

## 1. 原始资料与来源

| 资产 | 位置 | 来源 | 许可/使用 |
|---|---|---|---|
| CoreWeave companyfacts | 由 `companies.mjs` 实时读取 | `https://data.sec.gov/api/xbrl/companyfacts/CIK0001769628.json` | 美国联邦政府公开数据 |
| NVIDIA companyfacts | 同上 | `CIK0001045810` | 同上 |
| Microsoft companyfacts | 同上 | `CIK0000789019` | 同上 |
| CoreWeave 2026 Q3 10-Q | `companies.json.qualitative.CRWV.sourceUrl` | accession `0001769628-26-000465`，filed 2026-11-12 | 同上 |
| CoreWeave FY2025 10-K | `companies.json.qualitative.CRWV`（资产寿命、合同久期） | accession `0001769628-26-000104` | 同上 |
| NVIDIA FY2027 Q2 10-Q | `companies.json.qualitative.NVDA.sourceUrl` | accession `0001045810-26-000075`，filed 2026-08-26 | 同上 |
| Microsoft FY2027 Q1 10-Q | `companies.json.qualitative.MSFT.sourceUrl` | accession `0001193125-26-436133`，filed 2026-10-28 | 同上 |
| Discovery 01 审计 | `audit-d01.json` | 对 `../discovery01/coreweave-research.json` 的口径复核 | 项目自产 + SEC 公开数据 |
| 三家指标数据集 | `companies.json` | 81 条记录（78 条可复算 + 3 条期间对齐元数据），含 formula/inputs/value/unit/evidence | 项目自产 |
| 情景分析 | `scenarios.json` | 稳态 FCF、价值捕获、RPO 压力测试 | 项目自产 |
| D02 收尾复核 | `closeout.json` | 资本投入重叠、现金/总缺口、D&A、NVDA 上下界、稀缺性拆分、恒等式 vs 机制 | 项目自产 |
| 一致性检查 | `consistency.json` | 报告/假设/资产索引 30 项关键值/术语断言 | 项目自产 |
| 对话实验 | `self-research.json` | 本地 Ollama `fcode-qwen3-4b-16k`，真实 `/api/v1/agent/ask` | 项目自产，REAL_MODEL_LOCAL |
| 效率数据 | `efficiency.json` | 5 个任务的 token/时间/工具/合格产出 | 项目自产 |

## 2. 经济变量与定义

| 变量 | 定义 | 口径/陷阱 |
|---|---|---|
| Revenue | 各公司合并收入 | CRWV/MSFT 用 `RevenueFromContractWithCustomerExcludingAssessedTax`；NVDA 用 `Revenues` |
| Gross margin | (Revenue − cost) / Revenue | CRWV 的 COGS 不含 D&A（D&A 单列），MSFT 的 cost of revenue 含云 D&A；不可跨公司比较。CRWV 扣 D&A 后 TTM 13.65% |
| Operating margin | OperatingIncomeLoss / Revenue | 扣除 D&A 与 SG&A；不扣利息与税 |
| TTM | FY + YTD − prior YTD | 滚动 12 个月；NVDA 窗口比 CRWV/MSFT 早约 2 个月 |
| Cash capex | `PaymentsToAcquirePropertyPlantAndEquipment`（NVDA 用 `PaymentsToAcquireProductiveAssets`） | 现金口径；不含非现金 PPE、租赁 ROU |
| FCF（本报告） | OCF − cash capex | 不是 FCFF；未扣租赁本金、资本化利息、营运资本 |
| Total capacity investment | cash capex + 非现金 PPE 增加 + 经营/融资租赁 ROU 增加 | 仅 CRWV 9M 有完整披露；不是通用口径 |
| D&A | 现金流量表 D&A（MSFT 用 “Depreciation, amortization, and other” 42,131 TTM） | 会计折旧；不等于经济寿命 |
| Financial debt | 债务 + 融资租赁 | CRWV 用资产负债表 46,873（tag 47,505 有 632 重叠）；MSFT 用账面值 35,481（face 41,269 另存）；NVDA 用 LongTermDebt 33,366 |
| Liquidity | 现金 + 短期投资/有价债务证券 | MSFT 64,509；NVDA 56,586；CRWV 4,184；不含 NVDA 42,783 equity securities |
| Lease-adjusted net debt | 债务 + 融资租赁 + 经营租赁 − liquidity | 经营租赁是否算债务是口径选择，必须并列；负值 = 净现金 |
| RPO | RevenueRemainingPerformanceObligation | 合同额，不是现金；时间分布与可取消性未知 |
| Revenue / net PP&E | TTM revenue / period-end net PP&E | 受在建工程、租赁资产、资产爬坡影响 |

## 3. 计算公式与输入

- 三家指标：`companies.json.calculations[]`，每条含 `id`、`formula`、`inputs`、`value`、`unit`、`note`、`evidence`。
- D01 纠偏：`audit-d01.json.calculations[]`，34 条；`findings[]` 11 条（5 high / 5 medium / 1 low）。
- 情景：`scenarios.json.calculations[]`；所有非披露输入在 `inputs.assumptions[]` 与 `limitations[]` 标明 ASSUMPTION。
- 复算方式：
  ```bash
  node agent/eval/discovery02/companies.mjs
  node agent/eval/discovery02/audit-d01.mjs
  node agent/eval/discovery02/scenarios.mjs
  node agent/eval/discovery02/efficiency.mjs
  ```

## 4. 研究假设

完整版：`research/hypotheses.md`。

- H1：价值捕获跟随稀缺性，而不是资本投入规模。
- H2：资产寿命与残值风险由资产负债表所有者承担。
- H3：RPO/backlog 是需求信号，不是现金或利润。
- H4：覆盖率稳定时，资金缺口仍随资产规模放大。
- H5：AI-native 单位经济大多不可观察，会计代理会误导。

每条含机制、支持证据、竞争性解释、可复现关系、反例条件、未满足验证条件。

## 5. 已成立的事实级结论

1. Discovery 01 的 RPO“覆盖 3.25 年”表述不成立：3.25x 是近 24 个月 RPO 对当前年化收入的倍数，不是年限。
2. 受限现金 2.282B 不能当可用现金；用不受限现金 4.122B，净债务 62.097B（cash-only；companies 表含 62M 有价证券为 62.035B），12 个月到期本金/现金 2.59x。
3. CoreWeave 现金 FCF −17.92B 不是全部资本投入；加入 11.833B 非现金 PPE 与 11.297B 租赁 ROU 后，总产能投资 46.688B，OCF 覆盖率 12.1%，缺口 −41.05B。
4. 三家公司结构差异巨大：NVIDIA Capex/收入 2.4%、FCF 利润率 41.9%；Microsoft 39.2%、17.3%；CoreWeave 279.4%、−206.6%（TTM）。
5. FlowCredit 对话入口在修复 `calculate` 证据识别后，可以交付工具支撑的 54.72% 计算（S2）；但模型公式选择仍会错（S1/S3），且会跳过 `calculate`（S4）。

## 6. 尚待验证的问题

- GPU 利用率、有效算力、GPU-hour 售价/成本。
- 合同级毛利、RPO 可取消性、客户信用与违约条款。
- 资产经济寿命、残值、二级市场价格。
- 债务契约、实际利率、股权稀释、资产爬坡时间表。
- Microsoft AI-only 收入/利润；NVIDIA Data Center 分部毛利。
- FlowCredit 在更多任务、更多模型上的合格产出率与增量价值。

## 7. 下一次研究如何继续

1. 先读 `RESEARCH-ASSETS.md`、`research/hypotheses.md`、`REPORT.md`。
2. 用 `companies.mjs` 复算三家；新增公司时复制同一 `companies` 配置，保留 period/filed/balanceEnd。
3. 新增期间时追加 fact 记录，不改旧值；跨 filing 比较只用同一 filing 内的列。
4. 新增假设时写反例条件与未满足验证条件，不只写支持证据。
5. 对话实验先跑 `self-research.mjs`，保留失败路径；不要用“模型答对”替代证据审计。
6. 不把本索引当成已验证知识库；它只是可复算的研究起点。
