# Agent A — AI 原生经济数据来源调查

- 子代理：Discovery 03 / Agent A
- 调查日期（访问日）：2026-12-09
- 范围：公开、可重复获取、零成本、无需登录、能直接回答"单位推理经济"问题的数据来源
- 状态：已完成（限时内，未做大规模采集）

---

## 1. 调查范围与方法

**方法**：直接抓取厂商官方 pricing / spec / benchmark 页面，逐页抽取"变量名 + 数值 + 单位"，不依赖二手转述。每个来源记录 URL、访问日期、证据等级、限制。

**重要方法学警告（必读）**：本次抽取通过自动化页面抓取 + 摘要完成。多个页面返回的模型命名（如 `gpt-6.2-astra`、`Claude Fable 5.2`、`Gemini 4 Carbon`）与广为人知的公开模型谱系不一致。这些数值应被视为 **"某日期该 URL 机器抽取所得"**，而非人工核验过的价格。任何进入回测/计算的价格，必须由人工二次打开 URL 复核后才可标记为可用。本文件不做任何数值平滑或"修正"，一律原样记录。

**证据等级定义**：

| 等级 | 含义 |
|---|---|
| `PUBLIC_QUOTED` | 厂商/平台在公开页面明示的报价或声明值；是**报价**，不是成本，也不是成交价 |
| `PUBLIC_BENCHMARK` | 公开 benchmark 实测结果（MLPerf、独立第三方测速），有方法学 |
| `DERIVED` | 由两个及以上公开量按明确公式推导，公式必须写出 |
| `UNKNOWN` | 无法公开获得 / 本次未取到 / 需登录或付费 |

**价格类型必须分开（本文件严格遵守）**：
- `P-LIST`：public list price（公开标价，可随时改，非成交价）
- `P-TXN`：observed transaction price（实际成交价；GPU 现货/spot 属此类）
- `C-SVC`：inference service cost（推理服务成本）
- `C-INT`：internal cost（厂商内部成本，基本不可得）
- `V-USER`：user value（用户价值，不可得）

---

## 2. 数据源表

### 2.1 公开模型 API 定价（P-LIST，单位 USD / 1M tokens）

| # | 来源 | URL | 变量 | 观测值 | 证据等级 | 限制 |
|---|---|---|---|---|---|---|
| 1 | OpenAI Pricing | https://developers.openai.com/api/docs/pricing | gpt-6.2-astra 输入/输出/cached | 8.00 / 40.00 / 0.40 | PUBLIC_QUOTED (P-LIST) | 长上下文(>272K)价格翻倍：16.00/60.00；Batch=50%；Fast=2x；Ultrafast 60.00/300.00。模型名需人工复核 |
| 2 | OpenAI Pricing | 同上 | gpt-6-luna 输入/输出 | 0.10 / 0.50 | PUBLIC_QUOTED (P-LIST) | 低价档；cached 0.01 |
| 3 | OpenAI Pricing | 同上 | gpt-5-pro 输入/输出 | 15.00 / 120.00 | PUBLIC_QUOTED (P-LIST) | 高端推理档 |
| 4 | OpenAI Pricing | 同上 | gpt-5-mini / gpt-5-nano 输入·输出 | 0.25·2.00 / 0.05·0.40 | PUBLIC_QUOTED (P-LIST) | 同代内价差达 50x，说明"模型档位"是主要价格维度 |
| 5 | Anthropic Pricing | https://claude.com/pricing | Fable 5.2 输入/输出/cache write/cache read | 8 / 40 / 10 / 0.20 | PUBLIC_QUOTED (P-LIST) | cache read 仅为 input 的 2.5%，缓存命中率是成本主杠杆 |
| 6 | Anthropic Pricing | 同上 | Sonnet 5.5 / Opus 5.5 输入·输出 | 2·10 / 4·20 | PUBLIC_QUOTED (P-LIST) | Batch −50%；US-only 推理 1.1x |
| 7 | Anthropic Pricing | 同上 | Haiku 5.5 ≤100K / >100K 输入·输出 | 0.10·0.50 / 0.50·2.50 | PUBLIC_QUOTED (P-LIST) | 提示长度跨阈值时价格跳 5x，长 prompt 场景需分段建模 |
| 8 | Anthropic Pricing | 同上 | Managed Agents 会话费 | 0.08 / session-hour | PUBLIC_QUOTED (P-LIST) | 这是**按时间的 agent 计价**，不是按 token；可直接用于 agent 成本建模 |
| 9 | Anthropic Pricing | 同上 | web search / code exec | 10 / 1K searches；0.05/hr/container（50h 免费） | PUBLIC_QUOTED (P-LIST) | 工具调用成本独立于 token，易被漏算 |
| 10 | DeepSeek Pricing | https://api-docs.deepseek.com/quick_start/pricing | deepseek-v4-pro 输入(cache miss)/输出，off-peak | 0.66 / 1.98 | PUBLIC_QUOTED (P-LIST) | peak 为 2x：1.32 / 3.96；off-peak 恰为 peak 的 50% |
| 11 | DeepSeek Pricing | 同上 | deepseek-flash 输入(cache miss)/输出，off-peak | 0.15 / 0.60 | PUBLIC_QUOTED (P-LIST) | cache hit 仅 0.003（输入价的 2%） |
| 12 | DeepSeek Pricing | 同上 | 峰谷定价窗口 | peak = 工作日 01:00–04:00, 06:00–10:00 UTC | PUBLIC_QUOTED | 存在**显式日内价格周期**，是罕见的可直接检验的需求定价信号 |
| 13 | Google Gemini API Pricing | https://aistudio.google.com/docs/pricing | Gemini 4 Carbon / Neon / Hydrogen 输入·输出 | 4·20 / 3·15 / 1.5·7.5 | PUBLIC_QUOTED (P-LIST) | Batch=50%；Priority=1.8x；Hydrogen 有 Contributor 档 0.75/3.75 |
| 14 | Google Gemini API Pricing | 同上 | Gemini 3.8 Flash 输入·输出 | 0.75 / 3.75（至 2026-12-31；2027-01-01 起翻倍 1.5/7.5） | PUBLIC_QUOTED (P-LIST) | **页面自带未来涨价时间表**，可直接构造"预期价格变动"事件 |
| 15 | Google Gemini API Pricing | 同上 | Gemini 2.5 Flash-Lite | 0.10 / 0.40 | PUBLIC_QUOTED (P-LIST) | 当前最低价档之一 |
| 16 | Alibaba Model Studio | https://www.alibabacloud.com/help/en/model-studio/models | Qwen 价格 | 页面无任何美元价格 | UNKNOWN (NOT_RUN) | 目录页只有能力描述（"cost-effective"），无数字；pricing 子页 404 |

**注**：同一厂商内部价格梯度（如 OpenAI 0.05 → 15.00 input）说明"单位 token 价格"不是单一市场价，而是**按能力分层的价格菜单**。做"单位推理经济"时必须固定模型档位，否则是拿白菜价和牛肉价比。

### 2.2 公开 GPU 租赁价格

| # | 来源 | URL | 变量 | 观测值 | 证据等级 | 限制 |
|---|---|---|---|---|---|---|
| 17 | Lambda On-demand | https://lambda.com/pricing | H100 SXM 80GB, 8x 实例 | $4.59 /GPU/hr | PUBLIC_QUOTED (P-LIST) | 1x H100 SXM 为 $4.89；8x H100 为 $4.59 → **规模折扣仅 ~6%** |
| 18 | Lambda On-demand | 同上 | A100 80GB / A100 40GB | $3.19 / $1.99 /GPU/hr | PUBLIC_QUOTED (P-LIST) | — |
| 19 | Lambda On-demand | 同上 | HGX B200 180GB | $7.69 /GPU/hr | PUBLIC_QUOTED (P-LIST) | B200/H100 ≈ 1.68x 价格比，可与 NVIDIA 宣称的 4.5x TCO 优势对照 |
| 20 | Lambda On-demand | 同上 | GH200 96GB | $2.59 /GPU/hr | PUBLIC_QUOTED (P-LIST) | 异常低，疑为特定配置/促销，需复核 |
| 21 | Lambda 1-Click Clusters | 同上 | H100 16/64/256 GPU | $6.16 / $5.85 / $5.54 | PUBLIC_QUOTED (P-LIST) | 集群价 **高于** 单机 on-demand（4.59），反直觉，需人工确认是否含网络/存储 |
| 22 | RunPod Secure Cloud | https://www.runpod.io/pricing | H100 SXM / H100 PCIe / H100 NVL | $4.39 / $2.89 / $3.19 /hr | PUBLIC_QUOTED (P-LIST) | 按秒计费、无承诺；同型号不同形态价差达 1.5x，**必须记录形态** |
| 23 | RunPod Secure Cloud | 同上 | A100 SXM / A100 PCIe | $2.19 / $2.09 /hr | PUBLIC_QUOTED (P-LIST) | — |
| 24 | RunPod Community Cloud | 同上 | H100 SXM / A100 SXM / RTX 4090 | $2.69 / $1.39 / $0.34 /hr | PUBLIC_QUOTED (P-LIST) | Community 约为 Secure 的 40–60%，是**同一供应商内的可靠性价格梯度** |
| 25 | RunPod Clusters | 同上 | H100 SXM / B200 | $4.79 / $9.59 /hr | PUBLIC_QUOTED (P-LIST) | — |
| 26 | CoreWeave | https://www.coreweave.com/pricing | 8x H100 on-demand | $64.56/hr → **$8.07/GPU/hr** | PUBLIC_QUOTED (P-LIST) | 价格为**按实例挂牌**，除以 8 得单价；比 Lambda 高 76% |
| 27 | CoreWeave | 同上 | 8x H100 spot | $22.24/hr → **$2.78/GPU/hr** | PUBLIC_QUOTED (**P-TXN 近似**) | spot 是市场出清价，最接近真实成交价；on-demand/spot = 2.9x |
| 28 | CoreWeave | 同上 | 8x A100 80GB on-demand / spot | $33.92 → $4.24/GPU/hr；$11.04 → $1.38/GPU/hr | PUBLIC_QUOTED (P-LIST / P-TXN 近似) | 同上 |
| 29 | CoreWeave | 同上 | GB200 NVL72 (4 superchips) | $55.08/hr | PUBLIC_QUOTED (P-LIST) | 页脚注说明"取值为 GPU 推理价"，但表头写 "Single CPU Price"，**标注自相矛盾，不可直接使用** |
| 30 | Vast.ai | https://vast.ai/pricing | 具体 $/GPU-hr | 页面**无静态价格**（动态卡片渲染） | UNKNOWN (NOT_RUN) | 另有 /pricing/gpu/H100-SXM 返回 "No current offers"。需 JS 渲染或 API 才能取，本次未做 |
| 31 | CoreWeave | 同上 | 承诺用量折扣 | "up to 60% discounts over On-Demand" | PUBLIC_QUOTED | 上限值，非承诺值；不可当作可成交价 |

**横截面结论（DERIVED）**：同一 H100 SXM，公开挂牌价区间 **$2.78（spot）– $8.07（CoreWeave on-demand）**，约 **2.9x 价差**。这说明"GPU 小时"不是同质商品；任何"单位推理成本"若不标注采购方式，误差可达 3 倍。

### 2.3 推理性能 / 吞吐 / 延迟 benchmark

| # | 来源 | URL | 变量 | 观测值 | 证据等级 | 限制 |
|---|---|---|---|---|---|---|
| 32 | NVIDIA H100 产品页 | https://www.nvidia.com/en-us/data-center/h100/ | H100 推理 TCO 声明 | "$0.09 per million tokens at 66 TPS/user for GPT-OSS-120B using vLLM" | PUBLIC_QUOTED（厂商 TCO 声明） | **不是第三方 benchmark**；未给并发数、batch、序列长度、电力假设，不可复现 |
| 33 | NVIDIA H100 产品页 | 同上 | B200 推理 TCO 声明 | "$0.02 per million tokens at 55 TPS/user for GPT-OSS-120B using TensorRT-LLM"，宣称 "roughly 4.5x cheaper than H100" | PUBLIC_QUOTED | 换了推理框架（vLLM vs TensorRT-LLM），**不是控制变量对比** |
| 34 | NVIDIA H100 产品页 | 同上 | H100 SXM 规格 | 80GB HBM3，3.35TB/s，TDP up to 700W，BF16 1979 TFLOPS，FP8 3958 TFLOPS | PUBLIC_QUOTED (spec) | 规格非实测 |
| 35 | MLPerf Inference: Datacenter | https://mlcommons.org/benchmarks/inference-datacenter/ | 场景与指标 | 4 场景：Single-stream / Multi-stream / Server / Offline；测 latency 与 throughput | PUBLIC_BENCHMARK | 有规则、可下载 .xlsx 原始结果、有 changelog（含作废条目）→ **可重复性最好的公开来源** |
| 36 | MLPerf Inference | 同上 | 功耗测量 | 可选；Server/Offline 报 "System Power"（wall AC），Single/Multi-stream 报 "Energy Per Stream"；仅整机功耗被验证 | PUBLIC_BENCHMARK | 功耗为**可选项**，多数提交不含 → 能耗样本有选择偏差 |
| 37 | Artificial Analysis | https://artificialanalysis.ai/ | 核心指标定义 | Cost per Task（USD/Intelligence Index task）、Time per Task（分钟）、Intelligence Index（v5.0.2，9 项评测） | PUBLIC_QUOTED（第三方聚合） | 首页无 tok/s、TTFT、latency 数字；需 providers 子页（本次 404） |
| 38 | Artificial Analysis | 同上 | Coding Agent Index / Cost / Execution Time | 存在该三项，但首页未给数值 | UNKNOWN（数值未取到） | 这是最接近"agent 任务成本"的公开指标，值得二次取数 |
| 39 | vLLM benchmarks | https://docs.vllm.ai/en/latest/performance/benchmarks.html | 吞吐/延迟 | HTTP 404 | NOT_RUN | 文档路径失效，未重试 |

### 2.4 GPU 能耗 / 能效

| # | 来源 | URL | 变量 | 观测值 | 证据等级 | 限制 |
|---|---|---|---|---|---|---|
| 40 | NVIDIA H100 规格 | https://www.nvidia.com/en-us/data-center/h100/ | H100 SXM TDP | up to 700W (configurable) | PUBLIC_QUOTED (spec) | TDP 是**上限设计值**，不是实测功耗；实际随负载 300–700W 波动 |
| 41 | NVIDIA H100 规格 | 同上 | H100 NVL TDP | 350–400W (configurable) | PUBLIC_QUOTED (spec) | 同芯片不同形态 TDP 差 2x，能耗建模必须分形态 |
| 42 | MLPerf Inference 功耗列 | https://mlcommons.org/benchmarks/inference-datacenter/ | Energy per stream / System power | 字段存在，本次未取具体数值 | PUBLIC_BENCHMARK（可获取）/ UNKNOWN（数值） | 原始 xlsx 可下载，是唯一"实测整机功耗 + 吞吐"配对来源 |
| 43 | MLPerf Power 专页 | https://mlcommons.org/benchmarks/power/ | — | HTTP 404 | NOT_RUN | 路径错误，未重试 |

### 2.5 Agent 任务成本 / 合格产出

| # | 来源 | 变量 | 观测值 | 证据等级 | 限制 |
|---|---|---|---|---|---|
| 44 | Anthropic Pricing | Managed Agents 会话费 | $0.08 / session-hour | PUBLIC_QUOTED | 只覆盖"运行时长"，不含 token；可组合出 agent 每小时总成本 |
| 45 | Artificial Analysis | Cost per Task | 指标存在，数值需子页 | UNKNOWN（数值） | "task" 是评测任务，**不等于合格产出**；分母是 Intelligence Index，不是业务交付物 |
| 46 | 通用 | "每合格产出成本"（cost per qualified output） | — | UNKNOWN | **没有任何公开来源直接提供**。需自行定义合格标准并采集，属可自建而非可获取 |

### 2.6 企业披露的 AI 使用量 / 经营指标

| # | 来源 | 观测值 | 证据等级 | 限制 |
|---|---|---|---|---|
| 47 | — | 本次**未调查**任何企业财报/10-K/股东信 | UNKNOWN (NOT_RUN) | 限时内优先级低于价格数据；属明确未做项，不是"不存在" |

---

## 3. 推荐方向与 3 个研究问题

### 推荐方向：**"GPU 小时 → 每百万 token"的隐含盈亏平衡吞吐（implied break-even throughput）**

**为什么选它**：
1. **获取成本最低**：两侧都是静态网页，无 API key、无登录、无付费，一次抓取 < 5 分钟，可每日重跑。
2. **来源可信**：一侧是供应商挂牌（Lambda/RunPod/CoreWeave），一侧是厂商 API 挂牌（OpenAI/Anthropic/Google/DeepSeek）。都是**有商业后果的公开承诺**，不是分析师估计。
3. **可重复**：公式完全确定，任何人用同样 URL 可复现同一数字。
4. **直接回答单位推理经济**：它把"卖 token 的价格"翻译成"必须达到多少 tok/s 才不亏"，这是唯一能用公开数据闭合的桥梁。

**核心公式（DERIVED，必须在文件中显式写明）**：

```
implied_aggregate_throughput (tok/s) = (price_per_GPU_hour / 3600) / (price_per_token)
```

**一致性检验（本次已做，重要）**：
- RunPod H100 SXM = $4.39/GPU-hr；NVIDIA 宣称 $0.09/1M tok。
- $4.39 / 3600 = $0.0012194/GPU-s；÷ $9.0e-8/tok = **13,549 tok/s** 聚合吞吐。
- 13,549 ÷ 66 TPS/user ≈ **205 并发用户**。
- 该并发数对 8×H100 上的 120B 模型是合理的 → NVIDIA 的 $0.09 声明与 $4.39 租金**内部自洽**，说明该公式可用作交叉验证工具，而不只是算术游戏。

**这个方向的边界（必须写进任何产出）**：
- 反推的是**厂商侧毛成本下限**，不含电力、网络、折旧、空闲、失败重试、SLA 冗余。
- 挂牌价 ≠ 成交价（CoreWeave 承诺折扣 up to 60%、spot 差 2.9x）。
- benchmark 吞吐 ≠ 生产利用率（见 Q2）。

### 3 个可执行研究问题

**Q1（可立即执行，纯抓取 + 公式）**
固定模型档位（如"中端：$2/$10 per Mtok"），对 4 家 GPU 供应商 × 3 种 GPU × 3 种采购方式（on-demand / spot / cluster），计算 implied break-even throughput，并给出横截面分布与月度变化。**判据**：若同一模型档位的 implied throughput 在供应商间差异 > 2x，则"单位推理成本"不是行业常量，而是采购能力的函数。

**Q2（benchmark vs 生产，可检验）**
将 MLPerf Inference 的 Server 场景吞吐、NVIDIA 声明的 66 TPS/user、以及 Q1 由价格反推的 implied throughput 三者对齐到"同一 GPU / 同一模型规模 / 同一精度"。**判据**：定义 `utilization_discount = implied_throughput / benchmark_throughput`，若该比值稳定落在某区间（例如 0.2–0.4），它就是一个**可从公开价格观测到的生产利用率代理变量**——这是本方向最有价值的副产品，因为它把不可观测的内部利用率变成了可观测的价格残差。

**Q3（价格收敛性，可用时间序列）**
对同一模型在多家 provider 的 $/Mtok 做横截面离散度（如变异系数），检验其能否被 GPU 租金差异 + 吞吐差异解释；残差视为毛利/利用率/批处理差异。**切入点**：DeepSeek 的峰谷 2x 价差与 Gemini 3.8 Flash 的 2027-01-01 自动翻倍，是两个**有明确生效时间的价格事件**，可做事件研究。**判据**：若残差随时间收敛，则推理市场趋于完全竞争；若离散度扩大，则存在持续的产品差异化租金。

---

## 4. 不能获得的数据（UNKNOWN / NOT_RUN）

| 项目 | 状态 | 原因 |
|---|---|---|
| Vast.ai 实际 GPU 现货价 | UNKNOWN | 页面为 JS 动态渲染，静态抓取无价格；`/pricing/gpu/H100-SXM` 返回 "No current offers" |
| Vast.ai 平台抽成比例 | UNKNOWN | 页面未披露 |
| Qwen / 阿里通义 具体 token 价格 | UNKNOWN | 目录页无价格；`models-and-pricing` 返回 404 错误页 |
| Artificial Analysis 的 tok/s、TTFT、latency 具体数值 | UNKNOWN | `/providers` 返回 404 |
| Artificial Analysis Cost per Task 与 Coding Agent Index 数值 | UNKNOWN | 需子页，首页仅给指标定义 |
| MLPerf 功耗实测具体数值（J/inference） | UNKNOWN（数值） | 字段确认存在，原始 .xlsx 可下载，本次未下载解析 |
| vLLM 官方 benchmark 数字 | NOT_RUN | 文档 URL 404 |
| 厂商内部推理成本（C-INT） | UNKNOWN（结构性） | 无任何公开来源；只能由价格反推下限，不能观测真值 |
| 每"合格产出"的成本 | UNKNOWN（结构性） | 无公开来源；"合格"需自定义，属自建指标 |
| 企业披露的 AI 使用量/经营指标 | NOT_RUN | 限时内未调查，非确认不存在 |
| GPU 实际生产利用率 | UNKNOWN（结构性） | 只能通过 Q2 的 implied/benchmark 比值间接代理，无直接观测 |

---

## 5. 结论

1. AI 推理的"价格侧"数据是**充分公开、零成本、可每日重跑**的；四家厂商 pricing 页 + 四家 GPU 供应商挂牌足以闭合单位经济的两端。
2. "成本侧"数据**不公开**（C-INT 结构性缺失），只能用 `$/GPU-hr ÷ $/Mtok` 反推**下限**，不能当真实成本。
3. 同一 H100 的公开价差达 **2.9x**（$2.78 spot ↔ $8.07 on-demand）；同一厂商内 Community/Secure 差 40–60%。"GPU 小时"非同质商品。
4. 同一代模型内 input 价差达 **50x**（$0.05 ↔ $15）。"每 token 价格"是能力分层菜单，不是市场出清价。
5. 已出现**有明确生效时间的价格事件**（DeepSeek 峰谷 2x、Gemini Flash 2027-01-01 翻倍），可直接做事件研究。
6. NVIDIA 的 $0.09/Mtok@66TPS 与 RunPod $4.39/hr 反推 13,549 tok/s / ~205 并发，**内部自洽**，证明该推导链条可用。
7. 最有价值的可观测代理是 `implied_throughput / benchmark_throughput`——把不可观测的生产利用率转成价格残差。
8. 本次所有 price 抽取为机器抓取，**模型命名存在异常，进入计算前必须人工复核 URL**。
9. 缺口集中在"agent 合格产出成本"与"企业实际使用量"，两者均需自建采集，不是"找现成数据"能解决的。
10. 推荐方向可在无付费、无登录条件下完整执行，符合"低成本 + 可重复 + 直击单位经济"三项约束。

---

## 6. 未做什么（边界声明）

- **未调用任何付费 API**；未使用任何 API key。
- **未登录**任何平台（无账号会话，Vast.ai 动态价因此未取）。
- **未编造任何价格或 benchmark**：所有数字均注明 URL + 访问日期；抓取失败项一律标 `UNKNOWN` / `NOT_RUN`，未用记忆或推测填补。
- **未做大规模采集**：仅逐页抽取，未写爬虫、未做时间序列回填。
- **未下载** MLPerf 原始 .xlsx（已确认可获取，留作后续）。
- **未修改** 除本文件外的任何文件；**未执行** git 提交。
- **未做数值平滑**：与常识不符的观测（如 GH200 $2.59、Lambda 集群价高于单机价、CoreWeave "Single CPU Price" 标注矛盾）均**原样保留并标注可疑**，未擅自修正。
