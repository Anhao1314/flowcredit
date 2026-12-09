# Agent B — 证据核验 / 计算溯源 / 金融数据语义独立复核

- 范围：`agent/src/evidence-profile.js`、`agent/src/calculation.js`、`agent/src/connectors/sec-edgar.js`
- 方式：只读源码 + 在 `/tmp/ir01b/` 写一次性探针脚本（`node /tmp/ir01b/probe*.mjs`），未改核心文件、未提交、未联网。
- 限定状态：仅 REPRODUCED / PARTIAL / NOT_REPRODUCED / NOT_RUN。

## 结论表

| 问题 | 状态 | 代码行（文件:行） | 独立复现证据 | 缺口 |
|---|---|---|---|---|
| P0-02 指标身份错配 | REPRODUCED | `evidence-profile.js:340-348`（`isGroundedToken`）、`:193-199`（prompt 数字）、`:329-338`（`matchingFacts`）、`:322-327`（`factMatches`）、`:186,210-211,230,245`（entities 只收集） | `verifyClaims({answer:"净利润为 200 美元。",prompt:"收入 100 美元，债务 200 美元。"})` → `errors=[]`，`types=[USER_PROVIDED, MODEL_INTERPRETATION]`。5 个变体全部 0 error：净利润 100 由收入事实 100 支撑（指标替换）；答案不写年份时 2023 问题 + 2024 事实 0 error；`净利润 100 人民币` 对无单位 prompt 0 error；`B 公司净利润 100` 对 A 公司 prompt/fact 0 error；`收入 100 亿美元` 对 prompt `收入 100 美元` 0 error | 缺 5 类绑定：①metric：`fact.field/label` 从未与答案词语比对，`matchingFacts` 遍历全部 fact；②entity：`index.entities` 仅构建（`:186/210/230`）并被返回（`:245`），`verifyClaims` 从不读取，fact 归一化（`:221`）也不携带 company；③period：`periodFinding`（`:393-416`）仅在“数字碰巧命中某 fact”后、且答案上下文出现年份/Q/表单词时才触发，答案省略年份即静默；④unit：prompt 数字 meta 无 unit（`:198`），`claimValue` 仅用于 fact 匹配，无 fact 时无单位/量级校验；⑤evidence：`numbers` 是“答案里出现过的任意数字”集合，`isGroundedToken` 只用 `.has()`（`:341`），丢弃来源字段 |
| P0-02 附带：2% 数值容差把不同金额当同一事实 | REPRODUCED | `evidence-profile.js:322-327`（`factMatches` 相对 2% + 0.5） | fact=100 时 claim=102、101.9 均 0 error；fact=4900 时 claim=5000 0 error；fact=1e11 时 claim=1.02e11（$2B 差异）0 error；claim=103 才报错 | “同一数字”实际是 ±2%，未按货币/百分比/股数区分绝对与相对容差；证据匹配与数值核验共用该容差 |
| P0-03 大额金额逃逸（12 位过滤） | REPRODUCED | `evidence-profile.js:482-489`（`claimTokens`，`:486` 为 12 位过滤）、`:89-95`（`evidenceTokens`，`:93` 同一过滤，`:94` 年份过滤）、`:59-62`（`numericTokens` 先剥逗号） | `收入为 1234567890123 美元`（13 位）→ 0 error；`100000000000`（12 位）→ 0 error；`2024`（金额）→ 0 error；但 `1234567890123.45` 因带小数未被过滤 → `UNSUPPORTED_NUMBER`；`$100,000,000,000`（带逗号，过滤发生在剥逗号前）→ `UNSUPPORTED_NUMBER`，同一金额写成无逗号则逃逸；`overview.marketCap=500000000000` + 答案 `5000 亿美元` → 误报 `UNSUPPORTED_NUMBER:5000`，同额写入 `facts` 则 0 error | 过滤本为去 accession/长 ID，但：①金额 ≥1e11（12 位）与 ≥1e12（13 位）全部不核验；②阈值按“连续数字位数”，逗号格式化可绕过（同一金额两种结局）；③小数金额不被过滤，规则不一致；④accession `0001234567-24-000123` 因连字符被拆成 `0001234567`、`-24`、`-000123` 三个“负数/金额”，产生 3 个假 `UNSUPPORTED_NUMBER`，且 redaction 输出 `[未核实][未核实]-000123` 破坏 ID；⑤年份过滤（`:487`）把 `$2,024` 这类金额当成年份；⑥`Q1` 被拆出 `1` 导致假 error（见 P1-03） |
| P0-04 计算洗白 | REPRODUCED | `evidence-profile.js:350-365`（`arithmeticResults`）、`:340-348`（`isGroundedToken`，`:342` computed 匹配）、`:431-462`（`calculationFindings`）、`:541`（COMPUTED 全局） | `净利润 98765（98764+1=98765）`，prompt 仅收入 100/成本 50 → `errors=[]`，仅 `DERIVED_UNVERIFIED:98764`、`:1` warning，`types` 含 `COMPUTED`；`1+1=2。净利润为 2` → 2 被算式结果直接 grounding，仅 `1` warning | 只区分了“算术是否闭合”，未区分：①操作数来源（`:350-365` 只收集结果 `expected`，从不校验左右操作数）；②方法适用（任意恒等式都算合法，无财务恒等式/指标语义校验）；③输出含义（computed 结果是裸数字，无 label/unit/期间，`isGroundedToken:342` 用数值相等把任意位置出现的同值 token 都判为 grounded）；④`:541` 只要答案含任一正确算式就整体加 `COMPUTED` 类型，与具体结论无关 |
| P0-05 局部算式降级 | REPRODUCED | `evidence-profile.js:496,499-509`（`selfContained && computedResults.length`） | `100-50=50。净利润为 98765` → `DERIVED_UNVERIFIED/warning:98765`，0 error，原文保留；去掉算式后同一句 → `UNSUPPORTED_NUMBER/error:98765` | 降级条件是全局 `computedResults.length>0`，不要求该 token 与算式有任何关系；`selfContained` 只看 prompt 数字 ≥2、无 fact、非 external，与答案中算式是否相关无关；结果是无来源数字不再 redact |
| P1-03a 0.1+0.2 | REPRODUCED（显示/表示边界，非金融错误） | `calculation.js:39,61-141`；`evidence-profile.js:144-148,446` | `evaluateExpression("0.1+0.2").value = 0.30000000000000004`；答案 `0.1+0.2=0.3` 与 `=0.30000000000000004` 均 0 error（`equationsMatch` 1e-8 相对容差吸收） | 二进制浮点表示问题；对分位/金额无实质影响，但“精确相等”在 1e-8 相对精度外不可验证 |
| P1-03b 2^53 整数 | REPRODUCED（模块边界，极端量级才是金融错误） | `calculation.js:39,139`；`evidence-profile.js:144-148` | `evaluateExpression("9007199254740992+1").value = 9007199254740992`（静默丢 1，未 fail-closed）；答案 `9007199254740992+1=9007199254740993` 0 error：1e-8 相对容差在 9e15 量级允许约 9e7 绝对误差 | 合约只对非有限值 fail-closed（`:139`），对 IEEE754 不可表示的大整数静默返回错误有限值；真实风险不在单家公司金额，而在容差：1e12 基数允许 $10,000 绝对误差（已复现 `1000000000000-10000=1000000000000` 0 `CALCULATION_MISMATCH`），属金融错误 |
| P1-03c 1,2+3 | REPRODUCED（输入语义边界，具金融误读风险） | `calculation.js:29-30`（删除全部逗号）；`evidence-profile.js:59-62`（同样剥逗号） | `evaluateExpression("1,2+3").value=15`（解析为 12+3），`"1,5*2"=30`；答案 `1,2+3=15` 0 error；千分位与欧洲小数逗号不可区分 | 逗号被无条件当千分位删除；`1,5` 被读成 15，CSV/欧陆格式输入会静默错 10 倍；该输入边界没有任何提示或 fail-closed |
| P1-03d 期间记号误判 | REPRODUCED | `evidence-profile.js:482-489`（只删 10-Q/10-K 与年份，不删 Q1-Q4） | 答案 `Q1 收入为 100 美元`（prompt 100/50）→ `UNSUPPORTED_NUMBER:1` error，100 本身有据 | `Q1` 的 `1` 被当金额；与年份过滤不对称，属语义 token 化缺口 |
| SEC CONCEPT_MAP 经济含义等价性 | PARTIAL（源码逐行确认；未联网跑真实 SEC；已有 `connector-semantics.json` 合成 fixture 结果与源码一致） | `sec-edgar.js:33-47`；逐期回退 `:200-227`；`latestFacts:164-186`；仅 USD `:205` | 源码确认候选按下标“第一个有值即用”，`byEnd`（`:208-213`）按候选顺序而非口径选择；`fiscalYear/fiscalPeriod` 仅透传（`:223`） | 至少 6 个缺口见下节；核心是“同一 field/label 下混入不同经济口径”，且逐期可换口径而无概念漂移标记 |

## SEC CONCEPT_MAP 具体缺口（行号 + 经济含义）

1. **`debtUsd`（`sec-edgar.js:39`）把应计利息计入债务**：`LiabilitiesSubjectToCompromiseDebtAndAccruedInterest` 含 accrued interest，且是破产程序科目；与 `LongTermDebt`（账面长期债务）、`LongTermDebtNoncurrent`（仅非流动）、`LongTermDebtAndCapitalLeaseObligations`（含租赁）、`NotesPayableCurrent`/`ConvertibleNotesPayable`（单项票据）混为“Debt (carrying amount)”。同一 label 下 scope 可为“单张票据 / 非流动 / 含租赁 / 含应计利息”，不可比。候选还缺 `ShortTermBorrowings`、`CommercialPaper`、`FinanceLeaseLiability`、`OperatingLeaseLiability`。
2. **`cashUsd`（`:38`）可用现金 vs 含受限现金**：`CashAndCashEquivalentsAtCarryingValue` 为可用现金；回退项 `CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents` 含受限现金，仍标 “Cash & equivalents”。同时候选完全没有 `ShortTermInvestments`/`MarketableSecuritiesCurrent`，流动性口径系统性偏低。
3. **`equityUsd`（`:40`）母公司权益 vs 含 NCI**：`StockholdersEquity` 与 `StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest` 分母不同，直接影响 debt/equity、ROE；且未覆盖 `TemporaryEquity`/`RedeemableNoncontrollingInterest`/优先股，含 NCI 与不含 NCI 的期间切换不会留痕。
4. **`interestExpenseUsd`（`:42`）净额与总额混用**：`InterestIncomeExpenseNonoperatingNet` 是“利息收入-利息费用”的净额（可为负/净收入），与 `InterestExpense`（费用总额）、`InterestExpenseNonoperating`（仅非经营）、`InterestExpenseDebt`（仅债务）不是同一口径；用于利息保障倍数会方向性错误。
5. **`revenueUsd`（`:34`）含税/净额/旧准则混用**：`RevenueFromContractWithCustomerIncludingAssessedTax` 含代收流转税（虚高），`ExcludingAssessedTax` 不含；`Revenues` 可能含非合同收入；`SalesRevenueNet` 是 ASC 606 前净额口径。逐期回退可让同一时间序列在准则切换处静默改变毛/净与含税口径；且缺 `RevenuesNetOfInterestExpense`（银行/金融机构）。
6. **`costOfRevenueUsd`（`:41`）货物成本 vs 服务成本 / D&A 边界**：`CostOfGoodsSold` 仅货物，`CostOfGoodsAndServicesSold` 含服务，`CostOfRevenue` 是否含 D&A/摊销因公司而异；候选缺 `CostOfServices`，纯服务公司会直接 `missing`。
7. **`netIncomeUsd`（`:37`）只认 `NetIncomeLoss`（母公司口径）**：不含 `ProfitLoss`（含 NCI），也未覆盖 `NetIncomeLossAvailableToCommonStockholdersBasic`（扣优先股股息）；只在 `ProfitLoss` 披露的公司会缺失，而不是取到等价口径。
8. **`operatingCashFlowUsd`（`:43`）/`rdExpenseUsd`（`:44`）/`sbcExpenseUsd`（`:45`）scope 漂移**：OCF 总额 vs continuing operations（终止经营）；R&D 含/不含收购的 IPR&D；SBC 现金流加回总额 vs 按功能分摊额，均可逐期切换而无标记。
9. **仅 USD（`:205`）且 flow 期间窗口固定（`:170-173` 365±20 / 91±12 天）**：非 USD 记账的外国私人发行人直接全字段 missing（不是语义错，但会被解读为“无数据”）；52/53 周财年可通过，过渡期/半年报被静默丢弃。

## 3 个最高风险

1. **数字存在即证据（P0-02 + 2% 容差）**：结论只按“数字在 prompt/任意 tool payload 中出现过”成立，metric/entity/period/unit 全不绑定；再叠加 ±2% 匹配，`净利润 102` 可被收入 100 支撑、B 公司数字可借用 A 公司事实。这是“证据核验”层面的系统性假阴性，优先级最高。
2. **大额与格式化金额不受核验（P0-03）**：≥1e11 的整数金额、带年份形态的金额（`2024`）、带逗号的大额金额规则不一致（同一金额两种结局），而 accession 又被拆成假金额并遭 redaction 破坏。真实披露里大额与 ID 同时出现，误报/漏报都会发生。
3. **正确算式为任意数字背书（P0-04/P0-05）**：任意自洽恒等式把无来源数字升级为 COMPUTED，并让全局所有未支撑数字从 error 降为 warning、保留原文；操作数来源、方法适用、输出标签/单位均无校验。计算模块自身在 1e12 量级还有 $10,000 的相对容差与 2^53 静默丢精度。

## 未做什么

- 未修改任何核心源码、未提交 git、未写除本文件外的仓库文件；探针脚本仅在 `/tmp/ir01b/`。
- 未联网调用真实 SEC EDGAR（CONCEPT_MAP 为源码逐行 + 既有 `connector-semantics.json` 合成 fixture 交叉确认，故标 PARTIAL）；未重跑 `connector-semantics.mjs`/`reproduce.mjs`（会覆写仓库内 JSON 产物）。
- 未执行 risk-assistant 端到端/流式路径（P0-01、P1-02 不在本代理范围）。
- 未做全面重构建议、未给出修复方案、未评估其他连接器（HKEX 等）的同类语义问题。
