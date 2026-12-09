# Agent A · 可比性 / 数据边界审查（Discovery 02）

审查人：独立子代理 A（可比性/数据边界）
审查时点：2026-12-09
审查对象：CRWV / NVDA / MSFT 三家公司的期间、口径、XBRL 边界与缺失值处理

---

## 1. 审查范围与方法

**范围（只读，未修改任何输入）**

- `agent/eval/discovery02/companies.json`（含 `alignment`、`companies.*.income/cash/balance/derived`、`qualitative`、`calculations`、`dataGaps`、`limitations`）
- `agent/eval/discovery02/audit-d01.json`（`transcribed`、`calculations`、`findings`）
- `agent/eval/discovery02/research/hypotheses.md`（链条图、H1–H5、三个易误读点）
- `agent/eval/discovery02/scenarios.json`（`inputs`、`valueCapturePer100`、`rpoStress`、`limitations`）

**方法**

1. **期间核对**：逐项比对 `alignment.*.latestQuarter`、`income.latest/prior/ytd/ytdPrior/fy`、`derived.ttm` 的窗口拼接，手工推导每家的 TTM 起止日（不重算比率）。
2. **口径核对**：区分 company-level / segment-level / group-proxy 三种层级，检查每个比较块内三行是否同层级、同期间。
3. **XBRL 核对**：对 `concept` 字段逐个检查是否为同一会计准则标签、是否存在 tag 与资产负债表口径重叠、是否把 null 落成 0。
4. **缺失值核对**：检查 `null` 是否在派生层被保持，或在下游被 0/年化/插值替代。
5. **可复算核对**：检查 `calculations[].inputs` 是否都能在文件内找到对应字段。

**不做的**：不重算任何比率（B 负责）、不联网核对申报、不改数据、不做投资判断。

---

## 2. 逐项发现表

严重度：高＝会改变结论方向或排名；中＝会改变幅度或误读；低＝标注/命名问题。

| # | 问题 | 证据（file / 字段） | 严重度 | 建议 | 可比性 |
|---|---|---|---|---|---|
| F1 | **per-$100 三方口径不同**：CRWV＝全公司、Q3 2026（07-01..09-30）；NVDA＝全公司、Q2 FY2027（04-27..07-26）；MSFT＝分部（Agents and Infra）、Q1 FY2027（07-01..09-30），且只占公司收入 83.2%（76,795/92,279）。三行分别代表 100% / 100% / 83% 的收入，且两套期间 | `scenarios.json:valueCapturePer100`；`crwv_*_per_100`、`nvda_grossProfit_per_100`（value 72,142 / rev 96,221）、`msft_agents_infra_*_per_100` | 高 | 拆成“全公司组”与“分部组”两张表；或在每个数字上直接挂 `scope`+`period` 字段 | 不可比 |
| F2 | **scenarios.json 几乎没有期间元数据**：全文件只有 `generatedAt` 与一处 `"2026-09-30 net PP&E"`；4 条 `limitations` 没有一条提期间错配 | `scenarios.json` 全文；`limitations[0..3]` | 高 | 每个比较块加 `periodStart/periodEnd/asOf`；补第 5 条 limitation「NVDA 为 4–7 月，另两家为 7–9 月」 | 不可比 |
| F3 | **limitation 指向了错误对象**：`limitations` 说“NVIDIA Data Center is AI-heavy but not AI-only”，但 per-$100 里用的 NVDA 数字是**全公司**（gross profit 72,142 = 96,221 − 24,079 全公司 cost），连 Edge 的 7.5% 都在内，不是 Data Center。读者会以为已按 DC 口径处理 | `scenarios.json:limitations[3]` vs `calculations:nvda_grossProfit_per_100`；`companies.json:qualitative.NVDA.dataCenterSharePct=92.52` | 高 | 改成“NVDA 行＝全公司（含 Edge 7.5%），未使用 Data Center 口径”；若要 DC 口径，需说明 DC 无毛利披露 | 有限可比→不可比 |
| F4 | **同一视觉块内混 TTM 与单季**：hypotheses 链条图把「MSFT Capex/收入 42.7%（单季）」与「CRWV Capex/收入 279%（TTM）」并排；同一块里的 52.8% 是分部经营利润率、42.7% 却是全公司 capex 强度 | `hypotheses.md:16-17`；对应 `companies.json:derived.quarter.capexIntensityPct`(MSFT 42.66) 与 `derived.ttm.capexIntensityPct`(CRWV 279.36) | 高 | 同块统一到单季或统一到 TTM；MSFT 单季 capex 强度须标“全公司”，52.8% 须标“分部” | 不可比 |
| F5 | **NVDA 最新季可能已过期**：Q2 FY2027 结束 2026-07-26、2026-08-26 申报（滞后 31 天）。按同节奏，Q3（约 2026-10-25 结束）应在 ~2026-11-25 申报；报告生成于 2026-12-09，却写“no Q3 FY2027 10-Q is available”。**未联网，未验证** | `companies.json:alignment.NVDA.note`；`income.latest.filed=2026-08-26`；`generatedAt=2026-12-09` | 高 | 联网确认 EDGAR 是否已有 Q3 FY2027 10-Q；若有，应改用 Q3，期间差从 2 个月降到 0 | UNKNOWN |
| F6 | **`netDebt` 同名不同义**：MSFT 91,961 中 70,973（77%）是融资租赁；CRWV 43,400 中仅 649（1.5%）；NVDA 0。三家「净债务」的租赁占比 1.5% / 0% / 77%，横向排名无意义 | `companies.json:derived.balanceMetrics.netDebt`；`calculations:MSFT_net_financial_debt_m`(fin=70,973)、`CRWV_net_financial_debt_m`(fin=649)、`NVDA_net_financial_debt_m`(fin=0) | 高 | 拆成 `financialNetDebt`（不含租赁）与 `leaseAdjustedNetDebt` 两个键，任何跨公司表都用前者 | 不可比（按净债务排名） |
| F7 | **MSFT 债务未与资产负债表对账**：41,269 直接取 `DebtInstrumentCarryingAmount`；若该 tag 已含融资租赁，则 `leaseAdjustedNetDebt` 119,438 高估 70,973（59%）。CRWV 做了资产负债表行加总（audit-d01 DEBT-1），MSFT/NVDA 没有 → 验证强度不对称 | `companies.json:balance.debt.concept="DebtInstrumentCarryingAmount"`；`limitations[2]`；对照 `audit-d01.json:findings.DEBT-1` 与 `calculations.debt_balance_sheet_total_m` | 高 | 像 CRWV 一样，用资产负债表「短期债务＋长期债务」行加总，并与 tag 值并列差额 | 有限可比 |
| F8 | **null 被落成 0（第 4 项直接命中）**：NVDA `balance.financeLease = null`，但 `derived.balanceMetrics.financeLease = 0`，且 `NVDA_net_financial_debt_m` 显式以 `fin: 0` 参与计算。`limitations` 说“zero is not asserted, it is simply not tagged”，数据层却断言了 0 | `companies.json:balance.financeLease=null`；`derived.balanceMetrics.financeLease=0`；`calculations:NVDA_net_financial_debt_m.inputs.fin=0`；`limitations[3]` | 高 | derived 保持 `null`；另设 `financeLeaseBasis:"not_tagged"`；净债务给「已知下限」并注明可能偏低 | 有限可比 |
| F9 | **三家「现金」都不含短期投资**：只取 `CashAndCashEquivalentsAtCarryingValue`，未取 `ShortTermInvestments`/`MarketableSecurities`。MSFT、NVDA 历史上持有大额有价证券，净债务会被系统性高估，甚至可能改变净现金/净债务符号。具体金额未取，标 UNKNOWN | `companies.json:balance.cash.concept`（三家均同）；`balance` 无短期投资字段 | 中 | 补短期投资字段；或在所有净债务表头写死“仅现金及等价物，不含有价证券” | 有限可比 |
| F10 | **D&A 定义不同**：MSFT 用 `Depreciation`（单季 11,100），CRWV/NVDA 用 `DepreciationDepletionAndAmortization`。MSFT 现金流量表行是“折旧、摊销及其他”，当前口径漏掉无形资产摊销，`daToRevenuePct` 11.1% 被低估 | `companies.json:income.ytd.da.concept`；`derived.ttm.daToRevenuePct`（CRWV 53.11 / NVDA 1.22 / MSFT 11.06） | 中 | 统一到现金流量表的 D&A＋摊销合计行；或对 MSFT 明确标“仅折旧” | 有限可比 |
| F11 | **TTM 窗口只存在于自然语言**：`derived.ttm` 无 `windowStart/windowEnd`；窗口只在 `alignment.note` 和 `limitations` 里描述。任何下游排序无法自动阻止跨窗口比较。手推：CRWV/MSFT＝2025-10-01..2026-09-30，NVDA＝2025-07-28..2026-07-26 | `companies.json:derived.ttm`（无日期字段）；`alignment.note`；`limitations[4]` | 中 | 在 `derived.ttm` 加 `windowStart/windowEnd`，并加 `comparableTo:["CRWV","MSFT"]` 之类约束 | 有限可比 |
| F12 | **TTM 营业利润 9 个输入有 7 个不在文件内**：CRWV `-46/14/44`、NVDA `130,387/117,270/50,078`、MSFT `fy=155,237` 均无法在 `income.*` 中找到；`income.fy` 只有 revenue/cost/ocf/capex/da。artifacts 无法自洽复算 | `companies.json:calculations:CRWV_ttm_operating_income_m`、`NVDA_ttm_operating_income_m`、`MSFT_ttm_operating_income_m`；对照 `income.fy` 键集合 | 中 | 把 fy/ytd/ytdPrior 的 operatingIncome 写入 `income.*`，或在 calculation 里补 sourceUrl+concept | 可复算性缺口 |
| F13 | **`debtToEquity` 键名与定义不符**：实际存的是 lease-adjusted net debt/equity（CRWV 15.43 = 62,097/4,025；MSFT 0.254 = 119,438/470,509），不是 gross debt/equity（CRWV 应为 16.45，见 audit-d01） | `companies.json:derived.balanceMetrics.debtToEquity`；`calculations:*_lease_adjusted_debt_to_equity_x` | 中 | 改名 `leaseAdjustedNetDebtToEquity`；另出 gross 版本 | 有限可比 |
| F14 | **`revenuePerPpeX` 被当作生产率**：NVDA 21.2x / MSFT 1.0x / CRWV 0.17x 放进 H1「可复现关系」。该比率主要由商业模式决定（fabless 不持晶圆厂 vs 自建数据中心），且 NVDA 的 PP&E 截止 2026-07-26（早 2 个月）；不是效率指标 | `companies.json:derived.ttm.revenuePerPpeX`；`hypotheses.md:38`；`balance.ppeNet.end` | 中 | 改称“资本结构描述”，删除“生产率/效率”措辞；或改用同期间 PP&E 均值 | 不可比（作效率） |
| F15 | **RPO/收入在 JSON 层没有可比性标记**：13.4x / 2.0x / 0.01x 作为比率直接产出。H3 正文说明不可直接比较，但 `derived` 层没有 | `companies.json:derived.balanceMetrics.rpoToRevenue`；`hypotheses.md:H3` | 中 | 加 `comparability:"not_comparable"` 与 `rpoDefinition` 字段 | 不可比（作需求强度） |
| F16 | **MSFT 分部 cost/opex 出处未锚定**：`agentsAndInfraCostUsdM=23,887`、`agentsAndInfraOpexUsdM=12,350` 只给了 10-Q 整份 URL；ASC 280 只强制披露分部收入与利润，cost/opex 拆分需指明来自哪张表 | `companies.json:qualitative.MSFT.sourceUrl`（无 section 锚点） | 中 | 补表名/章节锚点；否则只保留分部收入与经营利润 | UNKNOWN（内部自洽但来源未证） |
| F17 | **`income.ytd` 对 MSFT 等于单季**：Q1 即 YTD，字段名会被误读为 9 个月；TTM 公式恰好正确（FY + Q1 − 上年 Q1），但标签有歧义 | `companies.json:companies.MSFT.income.ytd`（与 `latest` 完全相同） | 低 | 加 `ytdEqualsQuarter:true` 或改名 `fiscalYtd` | 可复算，标签需修 |
| F18 | **run-rate 混用两种年化基数**：收入/营业利润/利息＝Q3×4；D&A＝9M×4/3。已披露，可接受，但输出对象上无标记 | `scenarios.json:inputs.assumptions[0]`；`inputs.crwv.daRunRate=5905.33` | 低 | 把 `annualizationBasis` 写成字段而非仅文字 | 可接受 |
| F19 | **capex 标签不同**：NVDA 用 `PaymentsToAcquireProductiveAssets`，另两家用 `PaymentsToAcquirePropertyPlantAndEquipment`；前者语义更宽，`capexIntensityPct` 不是严格同定义 | `companies.json:income.ytd.capex.concept` | 低 | 统一标签；或对 NVDA 说明可能含非 PP&E 生产性资产 | 有限可比 |
| F20 | **CRWV 债务不是 XBRL 取值**：`balance.debt.concept="balance-sheet debt lines"`，sourceUrl 指向 10-Q HTML；在 `evidence=PUBLIC_DOCUMENTED+DERIVED` 的统一模型里是异类。优点是可对账（audit-d01 已核 46,873），缺点是不能由 companyfacts 复算 | `companies.json:balance.debt`；`audit-d01.json:calculations.debt_balance_sheet_total_m` | 低 | 保留，但加 `basis:"balance_sheet_sum"`，并把四条明细（9,183/1,389/32,417/3,884）写进 JSON | 可复算（需明细） |

### 通过项（确认没问题的部分）

| 项 | 证据 | 说明 |
|---|---|---|
| P1 期间标注在 `companies.json` 层是显式的 | `alignment.*.latestQuarter`、`offsetVsCalendarQ3`、`alignment.note` | 明写“Do not rank companies as if periods were identical”，方向正确 |
| P2 CRWV 债务已按资产负债表对账，并显式记录 tag 重叠 | `audit-d01.json:findings.DEBT-1`；`companies.json:limitations[1]` | 46,873 而非 47,505；632 的重叠已识别，未重复计入 |
| P3 CRWV 受限现金已从现金中剔除 | `balance.cash=4,122`；`restrictedCurrent=1,405`；`restrictedNoncurrent=877`；`audit-d01:CASH-1` | 4,122+1,405+877 与“现金含受限 6,404”一致 |
| P4 MSFT 分部与合并数完全对上 | `qualitative.MSFT`：76,795+15,484=92,279；40,558+5,357=45,915；76,795−23,887−12,350=40,558 | 分部加总无残差 |
| P5 NVDA Data Center 内部拆分自洽 | `qualitative.NVDA`：48,710+40,313=89,023；89,023+7,198=96,221；92.52% | 内部一致 |
| P6 缺失值大体保留为 null | `CRWV.balance.inventory=null`；`CRWV.derived.quarter.capexIntensityPct=null`；`NVDA/MSFT.restricted*=null` | 没有用 0 或插值填充（NVDA 融资租赁除外，见 F8） |
| P7 数据缺口清单完整 | `companies.json:dataGaps`（8 条，含利用率/GPU-hour/token/合同毛利/WACC/AI-only） | 与 H5 一致 |
| P8 纯 GPU 云的定性边界写清楚了 | `qualitative.CRWV.purePlay=true`；`qualitative.MSFT.note`；`qualitative.NVDA.note` | JSON 层没有把 group 当 AI |

---

## 3. 可比性逐项判断

| 比较项 | 判断 | 理由 |
|---|---|---|
| CRWV vs MSFT 最新单季收入/毛利率/经营利润率 | **可比** | 同期 2026-07-01..09-30，同为全公司口径 |
| CRWV vs MSFT vs NVDA 最新单季利润率 | **有限可比** | NVDA 为 2026-04-27..07-26；与另两家仅重叠 26/90 天（约 29%），71% 的时间在另两家窗口之前 |
| 三家 TTM 收入/毛利率/经营利润率/FCF 利润率 | **有限可比** | 公式统一（FY+YTD−上年 YTD），但 NVDA 窗口为 2025-07-28..2026-07-26，早 66 天；且窗口未在 JSON 中编码（F11） |
| 三家 TTM capex 强度 | **有限可比（作会计结构）／不可比（作效率）** | 都只含现金 capex，均剔除租赁 ROU 与融租取得；NVDA 为 fabless，2.4% vs 279% 是商业模式差，不是效率差 |
| 三家 TTM FCF 利润率 | **有限可比** | 同为 OCF − 现金 capex；但 capex 定义不对称（F19），CRWV 的非现金 PPE 11.8B 未进分母 |
| CRWV 单季 FCF / 单季 capex 强度 | **不可比（数据缺失）** | 季度现金流未提取，`derived.quarter.capexIntensityPct=null`；MSFT 有值 |
| 三家净债务 / 权益 | **不可比（按现有 `netDebt` 字段）** | 租赁占比 1.5% / 0% / 77%（F6）；现金不含短期投资（F9）；MSFT 债务未对账（F7）；NVDA 融资租赁 null→0（F8） |
| 三家债务总额 | **CRWV 可比；MSFT/NVDA 有限可比** | CRWV 已与资产负债表对账；另两家为单一 tag，未对账 |
| 三家租赁负债 | **有限可比** | 经营租赁为总额口径一致；NVDA 融资租赁缺失（null） |
| 三家 RPO / 收入 | **不可比（作需求强度）；有限可比（作合同期限结构）** | CRWV 为 take-or-pay GPU 合同，MSFT 含软件订阅，NVDA 为短周期订单；H3 已说明，JSON 未标 |
| 三家收入 / 净 PP&E | **不可比（作生产率）** | fabless vs 自建；NVDA PP&E 早 2 个月；CRWV 含 9.3B 未投产 CIP |
| per-$100 价值捕获（scenarios） | **不可比** | 100% / 100% / 83% 三种 scope × 两套期间 × 无期间元数据（F1/F2/F3） |
| MSFT 分部经营利润率 vs 公司经营利润率 | **不可比** | 52.8%（分部，含 M365 软件）vs 49.8%（全公司）；不能当 AI 基础设施利润率 |
| NVDA Data Center 收入拆分 | **仅 NVDA 内部可比** | 无法映射到另两家的分部；DC 毛利未披露 |
| 三家 D&A / 收入 | **有限可比** | MSFT 用 `Depreciation`，另两家用 D&A 合计（F10） |
| 客户集中度 / take-or-pay / 资产寿命 | **不可比** | 只有 CRWV 披露；另两家 null/未披露，不能当 0 或“同等” |
| 存货 / 存货周转 | **不可比** | CRWV `inventory=null`，NVDA/MSFT 有值 |

---

## 4. 三个最严重的可比性风险

### R1 · 口径错配被包装成“每 100 美元收入的价值捕获”（scope + period 双重错配）

`scenarios.json:valueCapturePer100` 是全项目最像“结论图”的产物，但它把三个不同东西并排放：

- CRWV：全公司，Q3 2026（07-01..09-30）；
- NVDA：全公司（含 Edge 7.5%），Q2 FY2027（04-27..07-26）；
- MSFT：**分部** Agents and Infra，只占公司收入 83.2%，Q1 FY2027（07-01..09-30）。

三重问题叠加：**层级不同（2 个全公司 + 1 个分部）、期间不同（两套）、文件里没有任何期间字段**。更糟的是 `limitations[3]` 写的是“NVIDIA Data Center is AI-heavy but not AI-only”，而实际用的是全公司数字——limitation 让读者以为已经处理过口径，实际上指错了对象。任何基于这张图的“NVDA 拿 66 美元、MSFT 拿 53 美元、CRWV 拿 5.7 美元”的叙述，都是把不同层级、不同季度的会计结果当成同一把尺子。

### R2 · 净债务/杠杆不是同一口径，且 MSFT 的 70.97B 融资租赁存在 59% 的双算敞口

`derived.balanceMetrics.netDebt` 同名不同义：融资租赁占 MSFT 净债务的 77%、CRWV 的 1.5%、NVDA 的 0%。与此同时：

- MSFT 债务 41,269 直接取 `DebtInstrumentCarryingAmount`，没有像 CRWV 那样与资产负债表行对账；若该 tag 已含融资租赁，`leaseAdjustedNetDebt=119,438` 会高估 70,973（59%）。
- NVDA `financeLease=null` 在派生层被写成 0 并参与公式，直接违反“missing ≠ zero”。
- 三家现金都只含 `CashAndCashEquivalents`，不含短期投资；对 MSFT/NVDA 会系统性高估净债务，量级未知（UNKNOWN）。

结论：现有杠杆排名（CRWV 15.4x ≫ MSFT 0.25x ≫ NVDA 0.07x）方向大概率成立，但**数值不可引用**，MSFT 一行尤其不可引用。

### R3 · 期间错配没有被机器可读地约束，且 NVDA 可能用了过期季度

- `companies.json` 的 `alignment` 是合格的（显式 start/end、offset、警告），但 `derived.ttm` 没有 `windowStart/windowEnd`，`scenarios.json` 连一个日期字段都没有。下游只要做一次排序，就会静默地把 2025-07-28..2026-07-26 和 2025-10-01..2026-09-30 当成同一窗口。
- NVDA 用 Q2 FY2027 的理由是“no Q3 FY2027 10-Q is available”。按 31 天的申报滞后推算，Q3（约 2026-10-25 结束）应在 ~2026-11-25 申报，而报告生成于 2026-12-09。**该断言很可能已不成立**（未联网，未验证）。若 Q3 已存在，则“NVDA 落后两个月”不是数据约束，而是选择；这会同时影响 R1 的期间错配和所有 TTM 对比。

---

## 5. 结论

1. 期间层：CRWV 与 MSFT 严格同期，NVDA 落后约 66 天且与另两家仅重叠 29%；`companies.json` 标注到位，`derived.ttm` 与 `scenarios.json` 未编码，存在静默跨期比较风险。
2. 口径层：JSON 的定性说明是诚实的（MSFT 分部非 AI-only、NVDA DC 非 AI-only），但 `valueCapturePer100` 把全公司/分部混排，且 limitation 指向错误对象——这是最严重的单点问题。
3. XBRL 层：CRWV 债务处理正确（46,873，已剔除 632 重叠）；MSFT 41,269 未对账、与 70,973 融资租赁的边界未证；NVDA 融资租赁 null 被落成 0。
4. 缺失值层：总体保留 null（CRWV 存货、单季 capex、受限现金），唯一实质性违反是 NVDA 融资租赁。
5. 可复算层：三个 TTM 营业利润的 9 个输入有 7 个不在 artifacts 内，需补字段。
6. 可直接横向引用的只有：CRWV vs MSFT 的同季全公司利润率、三家 TTM 的方向性结构差（毛利率、capex 量级、杠杆方向）。
7. 不可直接引用的：per-$100 图、净债务数值与排名、RPO/收入排名、收入/PP&E 排名、任何“覆盖率”数值。
8. 最高优先级修复：把 `valueCapturePer100` 拆层级并加期间字段；MSFT 债务按资产负债表对账；NVDA 融资租赁保留 null。
9. 次高优先级：联网确认 NVDA Q3 FY2027 10-Q 是否已申报；补短期投资口径。
10. 总体判断：**有限可比**。方向性结论可用，横截面数值与排名不可用。

---

## 6. 未做什么（明确边界）

- **未重算**任何比率或金额（那是 B 的职责）；本文只做期间拼接、口径归类与字段可追溯性检查，文中出现的数字均为原文件已有值或直接相加的对账。
- **未联网**：没有访问 SEC EDGAR、companyfacts 或任何 10-Q/10-K；F5（NVDA Q3 是否已申报）、F9（短期投资金额）、F16（分部 cost 出处）均为未验证项，标 UNKNOWN / NOT_RUN。
- **未修改**任何输入文件（`companies.json`、`audit-d01.json`、`hypotheses.md`、`scenarios.json` 均只读）。
- **未做**投资判断、估值、情景重跑或敏感性分析。
- **未审** `efficiency.json`、`self-research.json`、`companies.mjs`、`scenarios.mjs` 等不在本次范围内的文件。
- **未提交** git，未改动任何其他文件。
