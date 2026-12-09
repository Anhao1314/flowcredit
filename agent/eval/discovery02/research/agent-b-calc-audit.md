# Discovery 02 独立计算审计（Agent B，修正版复审计）

范围：修正后的 `companies.json`、`scenarios.json`、`analysis.json`；`audit-d01.json` 作为上下文；`agent/src/calculation.js` 作为求值器。只读，未修改任何数据文件。

## 方法

- 对每条 `calculations[]`，将 `inputs` 逐项代入 `formula`（按标识符边界替换），使用 `agent/src/calculation.js` 的 `evaluateExpression` 求值。
- 比较式：`abs(recorded - recomputed) <= 1e-9 * max(1, |recorded|, |recomputed|)`；同时检查绝对差是否超过 `1e-9`。所有可求值条目的绝对差均为 `0`。
- `formula`/`inputs`/`value` 为 `null` 的条目不做算术求值，单列为 N/A（非数值元数据）。
- 仅本地 Node 复算；未联网、未调用模型。
- `audit-d01.json` 的 34 条计算也做了同样的算术复核（34/34 pass），仅作上下文，不计入主汇总。

## 汇总

| 文件 | calculations 条目 | 可求值 | pass | fail | N/A |
|---|---:|---:|---:|---:|---:|
| companies.json | 81 | 78 | 78 | 0 | 3 |
| scenarios.json | 62 | 62 | 62 | 0 | 0 |
| analysis.json | 11 | 11 | 11 | 0 | 0 |
| 合计（上述三文件） | 154 | 151 | 151 | 0 | 3 |
| audit-d01.json（上下文，不计入合计） | 34 | 34 | 34 | 0 | 0 |

- companies 的 3 条 N/A 是 `CRWV_period_alignment`、`NVDA_period_alignment`、`MSFT_period_alignment`；它们是日期对齐元数据，不是计算。
- 最大绝对差 `0`；最大相对差 `0`。未发现 recorded 与 recomputed 不一致。

## 新增/变更条目复算

| 变更组 | 关键条目 | recorded = recomputed | 结果 |
|---|---|---|---|
| CRWV 流动性/净债务 | `CRWV_liquidity_m` 4,184；`CRWV_net_financial_debt_m` 43,338；`CRWV_lease_adjusted_net_debt_m` 62,035 | 是 | pass |
| CRWV 杠杆率 | `CRWV_lease_adjusted_net_debt_to_equity_x` 15.412422360248447；`CRWV_gross_debt_to_equity_x` 16.45192546583851 | 是 | pass |
| NVDA 流动性/净债务 | `NVDA_liquidity_m` 56,586；`NVDA_net_financial_debt_m` -23,220；`NVDA_lease_adjusted_net_debt_m` -17,726 | 是 | pass |
| NVDA 杠杆率 | `NVDA_lease_adjusted_net_debt_to_equity_x` -0.07741152220242463；`NVDA_gross_debt_to_equity_x` 0.1697061803444782 | 是 | pass |
| MSFT 流动性/净债务 | `MSFT_liquidity_m` 64,509；`MSFT_net_financial_debt_m` 41,945；`MSFT_lease_adjusted_net_debt_m` 69,422 | 是 | pass |
| MSFT 杠杆率 | `MSFT_lease_adjusted_net_debt_to_equity_x` 0.14754659315762292；`MSFT_gross_debt_to_equity_x` 0.2846513031631701 | 是 | pass |
| MSFT D&A | `MSFT_ttm_da_m` 42,131；`MSFT_ttm_da_to_revenue_pct` 12.160949068394695% | 是 | pass |
| 情景 CIP/生产性 PP&E | `crwv_construction_in_progress_m` 9,339；`crwv_productive_net_ppe_m` 47,439 | 是 | pass |
| 情景 base 6/8/10/12 年 | 维护 capex 7,906.5 / 5,929.875 / 4,743.9 / 3,953.25；FCF -4,249.166666666667 / -2,272.541666666667 / -1,086.5666666666666 / -295.91666666666697；margin -29.016434489665848% / -15.518585541291088% / -7.419876172266229% / -2.020736592916327% | 是 | pass |
| 情景 break-even | base 12.970925993437843；含 CIP 15.52442581115567；uplift 0/25/50 = 12.970925993437843 / 8.103782072452711 / 5.892653074744531；+100bp = 14.908017103937219 | 是 | pass |
| 情景含 CIP 上限 | 维护 9,463 / 7,097.25 / 5,677.8 / 4,731.5；FCF -5,805.666666666667 / -3,439.916666666667 / -2,020.4666666666672 / -1,074.166666666667 | 是 | pass |
| analysis 汇总 | `cross` 净债务/比率、`scenarios` break-even/FCF 与 companies/scenarios 一致 | 是 | pass |

新增/变更条目均无算术失败；`analysis.json` 的 11 条计算本身未变，但 `cross`/`scenarios` 汇总值已按修正后的 companies/scenarios 更新，抽查一致。

## 失败明细

数值失败：0 条。

| id | recorded | recomputed | 判断 |
|---|---|---|---|
| — | — | — | 无算术失败 |

非数值/不可求值条目（单独列出，不计入 fail）：

| id | recorded | recomputed | 判断 |
|---|---|---|---|
| CRWV_period_alignment | null | N/A | 日期元数据，不是计算；放在 `calculations[]` 属 schema/类型问题 |
| NVDA_period_alignment | null | N/A | 同上 |
| MSFT_period_alignment | null | N/A | 同上 |

由于没有 recorded 与 recomputed 不一致，无法归因为数据错误或公式错误；上述 3 条是结构问题，不是数值错误。

## 指定口径检查

### 1. TTM = FY + YTD − prior YTD

- 三家均按同一结构复算，且期间长度匹配：CRWV 为 FY2025 + 9M 2026 − 9M 2025；NVDA 为 FY2026 + H1 FY2027 − H1 FY2026；MSFT 为 FY2026 + Q1 FY2027 − Q1 FY2026。
- 结论：公式正确。需要注意 MSFT 的 `ytd` 实际只有 3 个月（Q1），字段名有误导；NVDA 的 TTM 窗口比日历 Q3 早约两个月，`alignment` 已披露。
- 修正版已把 TTM operating income 的 `fy`/`ytd`/`ytdprior` 输入写入 `companies.*.income` 期间对象；三家数值与 `calculations[].inputs` 一致，前一版的可追溯性缺口已修复。
- MSFT TTM D&A 使用 `cash.daOverride`（38,534 / 11,744 / 8,147），不是 `income.*.da` 的 Depreciation tag（34,300 / 11,100 / 7,100）；`daOverride` 的 note 已说明是 cash-flow “Depreciation, amortization, and other”。这属有意的口径选择，但下游若误用 `income.da` 会得到 38,300 而非 42,131。

### 2. CRWV TTM operating margin 是否应为负

- TTM operating income = `-46 + 14 - 44 = -76`；TTM revenue = `9,886`；TTM operating margin = `-76 / 9,886 × 100 = -0.768763908557556%`。
- 记录值 `-0.768763908557556`，复算一致，确为负。
- Q3 单季 operating margin = `207 / 3,661 × 100 = +5.6541928434853865%`；不能把单季正值当作 TTM。文件已分开记录，正确。

### 3. CRWV FCF = OCF − cash capex 是否被误称为 FCFF

- FCF = `7,197 - 27,618 = -20,421`；note 明确写 “TTM FCF = OCF - cash capex; not FCFF”。未误称 FCFF。
- 但 cash capex 只是现金口径：未含 9M 2026 非现金 PPE 增加 `11,833`、经营租赁 ROU `10,865`、融资租赁 ROU `432`；`audit-d01` 的总产能投资为 `46,688`（9M）。因此 `-20,421` 是现金 FCF，不是总投入口径，也不是 FCFF。`companies.limitations` 未提这一点，建议在 FCF 条目旁注明。
- 该 FCF 也未扣融资租赁本金（9M `37`）和资本化利息（9M `230`）；金额较小，但定义上仍不是完整 owner FCF。

### 4. 净债务：不受限现金/流动性、融资租赁重复、carrying vs face

- CRWV：`liquidity = 4,122 + 62 = 4,184`（现金 + marketable securities；不含受限现金 `1,405 + 877`）。`net financial debt = 46,873 + 649 - 4,184 = 43,338`；`lease-adjusted = 46,873 + 649 + 18,697 - 4,184 = 62,035`。融资租赁 `649` 只加一次；`debt` `46,873` 是资产负债表债务行，`audit-d01` 说明 XBRL tagged `47,505` 才与融资租赁有约 `632` 重叠。按 `46,873` 口径没有重复加 `649`。`audit-d01` 的 `62,097` 是现金-only 口径，与本文件 `62,035` 的差异就是 `62` marketable securities，属口径差异而非错误。
- NVDA：`liquidity = 22,443 + 34,143 = 56,586`；`net financial debt = 33,366 + 0 - 56,586 = -23,220`（净现金）；`lease-adjusted = 33,366 + 5,494 - 56,586 = -17,726`。`balance.financeLease` 仍为 `null`，`financeLeaseBasis` 写 `not_tagged; treated as 0 => net debt is a lower bound`；`gross debt/equity = 38,860 / 228,984 = 0.1697061803444782`。liquidity 不含 `42,783` marketable equity securities；若纳入，净现金更大，因此 `-23,220` 是保守口径。基本符合“不宣称 0”，但 `derived.balanceMetrics.financeLease` 仍是数值 `0`，下游若只读该字段仍可能当成事实；建议保留 `null` 或加显式 `financeLeaseAssumption`。
- MSFT：债务改用账面值 `35,481 = 4,391 + 31,090`；`debtFace = 41,269` 另存。`liquidity = 20,281 + 44,228 = 64,509`；`net financial debt = 35,481 + 70,973 - 64,509 = 41,945`；`lease-adjusted = 35,481 + 70,973 + 27,477 - 64,509 = 69,422`。融资租赁 `70,973` 是单独项目，未与债务重复。`gross debt/equity = (35,481 + 70,973 + 27,477) / 470,509 = 0.2846513031631701`；`lease-adjusted net debt/equity = 69,422 / 470,509 = 0.14754659315762292`。
- 命名已修正：`debtToEquity` 改为 `leaseAdjustedNetDebtToEquity`，并新增 `grossDebtToEquity`；`analysis.cross` 只保留净口径比率，gross 版本仅在 `companies.derived` 中，若 analysis 单独消费会缺 gross。两者数值与 companies 一致。
- 仍需注意：`grossDebtToEquity` 使用 carrying debt，不使用 `debtFace`；MSFT 的 face 与 carrying 差 `5,788`，这是披露口径差异，不是算术错误。

### 5. RPO 倍数与覆盖年限是否混淆

- `CRWV_rpo_to_ttm_revenue_x = 132,300 / 9,886 = 13.382561197653247x`；note 是 “period-end RPO / TTM revenue”，单位为 `x`，没有写“年”。算术正确。
- 但 `13.38x` 大于 RPO 最长期限 `86` 个月（约 `7.17` 年），所以它不可能是“覆盖年限”；只能理解为合同额相对当前一年收入的倍数。`audit-d01` 用年化 Q3 收入 `14,644` 得 `9.03x`，与本文件 `13.38x` 的差异来自分母（TTM vs run-rate），不是算术错误，但跨文件不可直接比较。
- 近 24 个月 RPO `47,628` 是 `3.25x` 年化 Q3 收入（audit-d01）或 `4.82x` TTM 收入；两者都是倍数，不是“3.25 年覆盖”。D02 三文件未写“3.25 年”，这一点正确。
- 跨公司 RPO/revenue 倍数不可直接比较：NVDA 的 RPO 仅 `3,200M`（对 TTM 收入 `0.0106x`），MSFT 为 `683,000M`（`1.97x`），CRWV 为 `132,300M`（`13.38x`）；三家 RPO 的定义、范围和合同期限不同。算术均正确，但并列排名会误导。
- `crwv_rpo_near_24m_m` 的 evidence 标为 `SCENARIO`，但 `36%` 是披露的 RPO schedule（`audit-d01`/`qualitative`），乘法本身是 DERIVED；evidence 分类偏低，属标注问题。

### 6. 情景中 maintenance capex = PP&E / life 与 CIP

- 修正版已把 base case 改为 productive net PP&E：`56,778 - 9,339 = 47,439`。6 年维护 capex `47,439 / 6 = 7,906.5`，FCF `3,657.333333333333 - 7,906.5 = -4,249.166666666667`，margin `-29.016434489665848%`；break-even `47,439 / 3,657.333333333333 = 12.970925993437843` 年。
- 含 CIP 的旧口径保留为上限：`56,778 / 6 = 9,463`，FCF `-5,805.666666666667`，break-even `15.52442581115567` 年。8/10/12 年同样分别保留 base 与 including-CIP 两套值，均已复算通过。
- `scenarios.inputs.assumptions` 已明确 “Maintenance capex = productive net PP&E (net PP&E minus CIP) / replacement life. The version using total net PP&E including CIP is shown as an upper bound. Replacement cost is assumed equal to book value.” 单条计算 note 也加了 `(ASSUMPTION)`；`limitations` 说明 base 排除 CIP、含 CIP 提高 break-even。前一版的 CIP 矛盾与行级标注问题已修复。
- 仍需注意：base 仍用 net PP&E（已折旧）而非 gross PP&E，且把 6 年 technology equipment 会计寿命套到全部 productive PP&E（含最长 12 年的数据中心设备）；“replacement cost = book value” 是强假设。方向是：net PP&E 可能低估 replacement cost，6 年套全资产可能高估维护 capex；这是情景假设，不是工程估计。

### 7. 百分比/百万/十亿换算

- 审计的三个文件中未发现 `1000x` 换算错误。所有能在 `companies.*.income`/`balance`/`cash.daOverride`/`qualitative` 中找到对应来源的 inputs，均与原始美元值除以 `1e6` 一致：CRWV RPO `132,300M = 132.3B`；MSFT RPO `683,000M = 683B`；MSFT commercial RPO `203,100M`；NVDA RPO `3,200M`；MSFT D&A `42,131M`。
- `crwv_rpo_stress_lost_10_to_revenue_pct` 的 `32.52%` 与 25% 情形的 `81.31%` 是“24 个月累计损失 / 一年收入”，不是年度损失率。25% 情形超过 80%，容易被误读为一年内损失 81% 收入。note 写的是 “as % of current annual run-rate”，字面正确，建议加 “cumulative 24m”。
- `audit-d01` 的 B/M 笔误已修正：“区间 2.433–13.407B”、资金缺口 `-41.05B`、`-11.91B` 均已正确；前一版的 `2433.0–13407.0B`/`-41050.0B`/`-11910.0B` 不再出现。

## 其他命名/口径问题

- `CRWV_ttm_revenue_per_net_ppe_x` 用 TTM revenue / period-end net PP&E；流量除以期末存量，且 PP&E 含 CIP，turnover 会被压低；应标注 period-end 或改用平均 PP&E。NVDA/MSFT 同样。
- 25%/50% uplift 情景现在明确标为 “same asset base”，并说明代表 higher utilization/price/mix，不是 volume growth；这是正确的披露。仍需注意：若读者把 uplift 当作新增产能，break-even life 会偏乐观。
- `crwv_interest_rate_shock_100bp_m` 对全部 financial debt + finance lease 加 100bp；未说明是否全部浮动利率，finance lease 可能固定。应标为假设。
- `crwv_run_rate_interest_m` 的 `Q3×4 = 3,076` 与 `9M×4/3 = 2,696` 差约 14%；用 Q3 run-rate 会偏高，应说明选择。
- `CRWV_ttm_*` 与 `audit-d01` 的 9M 指标不可混用：D&A/revenue `53.1%`（TTM）vs `53.3%`（9M）；OCF coverage `26.1%` vs `23.9%`；capex intensity `279.4%` vs `283.3%`；RPO `13.38x` vs `9.03x`。各自内部一致。
- `analysis.msft_commercial_rpo_within_12m_m = 677,000 × 30% = 203,100`；若 30% 是 total RPO `683,000` 的比例，应为 `204,900`，差 `1,800`（约 0.9%）。分母是 commercial 还是 total 未在文件中说明。
- `analysis.crwv_total_investment_to_revenue_x = 5.62x` 是 9M/9M，不是年化；与 `CRWV_ttm_capex_intensity_pct` 的 `279%` 不可直接比较。
- `CRWV_net_ppe_m` 的 formula 只有 `ppe`，是 passthrough，不是派生计算；`crwv_construction_in_progress_m` 同理是输入转写。可保留，但不应计入“派生计算”数量。
- NVDA `financeLease` 在 balance 为 `null`，但 `derived.balanceMetrics.financeLease` 为 `0`；虽然 `financeLeaseBasis` 已标 `not_tagged`，仍建议下游不要引用该数值 0。net debt `-23,220` 和 gross ratio `0.1697` 都应理解为“未含未知融资租赁”的下限/近似。

## 结论

- 修正版 151 条可求值计算全部与记录值完全一致（绝对差 0），0 条算术失败；3 条 null 元数据为 N/A。
- 新增/变更的流动性、净债务、carrying vs face、MSFT D&A、CIP 情景和 gross/net 杠杆率均复算通过。
- TTM 公式、CRWV 负 TTM operating margin、不受限现金/流动性、融资租赁不重复、FCF 未误称 FCFF，均成立。
- 主要剩余风险是口径/命名：RPO 倍数被读成覆盖年限、现金 FCF vs 总投入、NVDA 融资租赁 0 占位、net PP&E/6 年寿命假设、24 个月累计 RPO 压力、MSFT commercial RPO 分母。
- 未发现 recorded 与 recomputed 不一致，无法归因为数据错误或公式错误；前版的 TTM op income 可追溯性缺口和 audit-d01 B/M 笔误已修复。

## 未做什么

- 未评价经济结论、投资含义或预测合理性。
- 未联网、未调用模型；仅本地 Node + `calculation.js`。
- 未修改任何数据文件；未提交 git。
- 未独立核对 SEC 原始 filing；以 `companies.json`/`audit-d01.json` 的记录值为输入，只验证算术与内部一致性。
- 未复算 `self-research.json`、`efficiency.json` 等其他文件；`audit-d01.json` 只做上下文 34 条复核。
- 未对 3 条 null 元数据做数值求值（N/A）。
