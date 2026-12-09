# Discovery 03 · AI 原生单位经济案例

**研究问题**：在公开 API 报价与公开 GPU 租金下，每 100 万输出 token 0.60 美元能否覆盖 H100 GPU 小时成本？需要多少聚合吞吐/利用率？

**数据访问日**：2026-12-09  
**证据等级**：PUBLIC_QUOTED（报价）+ DERIVED（公式）+ SCENARIO（吞吐/利用率）+ UNKNOWN（模型-硬件映射、真实成本）。

## 1. 原始报价

| 项目 | 值 | 来源 | 类型 | 限制 |
|---|---:|---|---|---|
| DeepSeek `deepseek-flash` 输出价（off-peak） | $0.60 / 1M tokens | https://api-docs.deepseek.com/quick_start/pricing | P-LIST | 峰值 $1.20；不是成本或成交价 |
| DeepSeek `deepseek-flash` 输入价（cache miss, off-peak） | $0.15 / 1M tokens | 同上 | P-LIST | 本案例只算输出 token |
| RunPod H100 SXM（Secure Cloud） | $4.39 / GPU-hour | https://www.runpod.io/pricing | P-LIST | 挂牌价；不是企业采购成本 |
| CoreWeave 8×H100 spot | $22.24 / 实例-hour → $2.78 / GPU-hour | https://www.coreweave.com/pricing | P-TXN 近似 | spot 出清价；页面标注有矛盾，按 8 卡除 |
| CoreWeave 8×H100 on-demand | $64.56 / 实例-hour → $8.07 / GPU-hour | 同上 | P-LIST | 同上 |
| NVIDIA H100 TCO 声明 | $0.09 / 1M tokens at 66 TPS/user | https://www.nvidia.com/en-us/data-center/h100/ | 厂商声明 | 非第三方 benchmark；用于交叉检验 |

## 2. 公式

```text
每 token GPU 成本 = GPU $/hour ÷ 3600 ÷ (聚合吞吐 tokens/s × 利用率)
每 100 万 token 成本 = 每 token 成本 × 1,000,000
盈亏平衡聚合吞吐 = (GPU $/hour ÷ 3600) ÷ API 每 token 价格
所需利用率 = 盈亏平衡聚合吞吐 ÷ benchmark 聚合吞吐
每任务成本 = 每 100 万 token 成本 × 任务 token 数 ÷ 1,000,000
```

## 3. 结果（benchmark 吞吐 = 3,000 tok/s 情景）

| GPU 采购 | $/GPU-hour | 盈亏平衡吞吐 | 3,000 tok/s 下所需利用率 | 50% 利用率成本/1M | 50% 毛利率 | 100% 利用率成本/1M | 100% 毛利率 |
|---|---:|---:|---:|---:|---:|---:|---:|
| CoreWeave spot | 2.78 | 1,287 tok/s | 42.9% | $0.515 | **+14.2%** | $0.257 | +57.1% |
| RunPod Secure | 4.39 | 2,032 tok/s | 67.7% | $0.813 | **−35.5%** | $0.406 | +32.3% |
| CoreWeave on-demand | 8.07 | 3,736 tok/s | 124.5% | $1.494 | **−149.1%** | $0.747 | −24.5% |

**读法**：
- 同一 API 价格下，GPU 采购方式决定结论：spot 在 50% 利用率仍有正毛利；RunPod 需要约 68% 利用率才打平；on-demand 在 3,000 tok/s 下即使 100% 利用率也不够。
- 这不是“DeepSeek 亏损”的证据；DeepSeek 的实际硬件、吞吐、利用率和成本都未知。它只说明“公开报价 + 公开租金”这一组假设下的盈亏平衡条件。
- 若真实聚合吞吐只有 1,000 tok/s，三种采购方式都需要 >100% 利用率；若 4,000 tok/s，所需利用率降到 32%–93%。

## 4. 吞吐敏感性

| benchmark 吞吐 | spot 所需利用率 | RunPod 所需利用率 | on-demand 所需利用率 |
|---:|---:|---:|---:|
| 1,000 tok/s | 128.7% | 203.2% | 373.6% |
| 2,000 tok/s | 64.4% | 101.6% | 186.8% |
| 3,000 tok/s | 42.9% | 67.7% | 124.5% |
| 4,000 tok/s | 32.2% | 50.8% | 93.4% |

## 5. 交叉检验

NVIDIA 声明 $0.09/1M、66 TPS/user；用 RunPod $4.39/hr 反推：
- 隐含聚合吞吐 = (4.39/3600) / (0.09/1e6) = **13,549 tok/s**
- 隐含并发用户 = 13,549 / 66 = **205.3**

这说明“GPU 小时价格 ↔ token 价格 ↔ 每用户吞吐”这条链在数量级上自洽；但 NVIDIA 的 $0.09 是厂商 TCO 声明，不是 deepseek-flash 的实测，也不是第三方 benchmark。

## 6. 不能推出

- 不能推出 DeepSeek 的真实推理成本或毛利率。
- 不能推出“API 价格低于成本”这一普遍结论；本案例只针对一组报价/租金/吞吐假设。
- 不能把 3,000 tok/s 当作 deepseek-flash 的实测吞吐；它是情景假设。
- 不能忽略输入 token、电力、网络、CPU、存储、空闲、重试、SLA 与毛利。
- 不能把 GPU 租金当作企业采购成本；spot/on-demand/承诺折扣差异可达 2.9x。

## 7. 复算

```bash
node agent/eval/discovery03/case/unit-economics.mjs
```

输出：`unit-economics.json`，含每条计算的 formula/inputs/value/unit/note 与 unknowns/counterexamples。
