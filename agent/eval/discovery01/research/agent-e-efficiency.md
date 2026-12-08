# Agent Economic Efficiency — Discovery 01

**日期**：2026-12-09  
**数据来源**：`agent/eval/reform02c/*.json`、`agent/eval/reform02d/*.json`（只读，未改）  
**方法**：只统计已落盘的 `usage.total_tokens`、`ms`、行数；质量标签直接抄自两份 REPORT.md，不重判、不补值。  
**本地模型**：`fcode-qwen3-4b-16k:latest`（Ollama，temperature 0）。无付费 API、无新模型调用、无美元换算。

---

## 1. 文件 → 条件 → 规模 → 质量

C 条件。`tokens` 只累加 `usage` 非 null 的行；缺失行单独标出，不插补。

| 实验文件 | 条件 | 行 | 有 usage 行 | 总 token | 总 ms | 均 token/行 | 均 ms/行 | 质量（PASS/PARTIAL/FAIL/NOT_RUN） |
|---|---|---:|---:|---:|---:|---:|---:|---|
| `reform02c/runs-local-before.json` | C / `dcee707` | 5 | 4（B1 超时无 usage） | 25,161 | 221,049 | 6,290.2 | 44,209.8 | 0 / 0 / 4 / 1 |
| `reform02c/runs-local.json` | C / `ac7d60c` | 5 | 5 | 32,137 | 214,136 | 6,427.4 | 42,827.2 | 0 / 0 / 5 / 0 |
| `reform02d/runs-c0b.json` | C / `5ccbe79` | 5 | 5 | 32,092 | 217,426 | 6,418.4 | 43,485.2 | 0 / 0 / 5 / 0 |
| `reform02d/runs-c1.json` | C / `3da5a5e` | 5 | 4（B1 `MODEL_ABORTED`） | 26,582 | 460,617 | 6,645.5 | 92,123.4 | 1 / 0 / 3 / 1 |
| `reform02c/runs-b1-0d6d951.json` | C / `0d6d951`（仅 B1） | 1 | 1 | 6,976 | 74,841 | 6,976.0 | 74,841.0 | 0 / 0 / 1 / 0 |
| `reform02d/runs-new-c1.json` | C / `3da5a5e`（N1/N5/N6/N8） | 4 | 4 | 43,446 | 333,658 | 10,861.5 | 83,414.5 | 0 / 2 / 2 / 0 |
| `reform02d/runs-new-n8.json` | C（N8 重跑，**不计入**） | 1 | 1 | 6,155 | 20,479 | 6,155.0 | 20,479.0 | 0 / 1 / 0 / 0 |

基线（A/B/M 的文本在 before/after/C0b/C1 四个文件中逐字相同，因此**只计一次**，以 `runs-local.json` 为准）：

| 条件 | 行 | 总 token | 总 ms | 均 token/行 | 均 ms/行 | 质量（PASS/PARTIAL/FAIL/NOT_RUN） |
|---|---:|---:|---:|---:|---:|---|
| A 纯模型 | 5 | 3,179 | 138,116 | 635.8 | 27,623.2 | 2 / 3 / 0 / 0 |
| B 确定性 | 5 | 0（无模型） | 484 | 0 | 96.8 | 0 / 2 / 3 / 0 |
| M 最小 Harness | 5 | 6,979 | 181,169 | 1,395.8 | 36,233.8 | 2 / 3 / 0 / 0 |

**计数口径（去重后）**：6 个主实验文件 + A/B/M 各一份 = **40 行**，其中 33 行有模型 usage（5 行 B 按设计不调模型，2 行记 `usage=null`）、**累计 176,552 token / 1,841,496 ms**；可用（PASS+PARTIAL）15 行，正确（PASS）5 行。

### 1.1 重复与权威文件（重要）

| 文件 | 判定 |
|---|---|
| `reform02d/runs-c0.json` | **副本**：`runs` 数组与 `generatedAt` 与 `reform02c/runs-local.json` 逐字节相同（note 也写 "copied from REFORM 02C after-run"）。不计入。 |
| `reform02d/runs-c0b.json` | 180s 重跑，**C 的回答文本与 02C-after 逐字节相同**；仅 A1 的 completion 差 45 token（647 vs 692），延迟不同。C0 的延迟以此文件为准，token 差异不构成质量差异。 |
| `reform02d/runs-new-n8.json` | N8 单题重跑，usage 与 `runs-new-c1` 的 N8 完全相同（6,155）。不计入。 |
| `runs-c1-preliminary / -a1 / -a1b / -a1c` | A1 单题校准（72.0s / 95.1s 超时 / 101.6s / 94.8s），不属于 5 行序列。不计入。 |
| `reform02c/runs-b1-0d6d951.json` | 只对"B1 在 exact commit 上也拒答"这一条断言有效，1 行，单独列。 |

---

## 2. 效率比率（只在有文档化质量标签处计算）

分母是"该实验整批里被判定为可用/正确的行数"，分子是该批总 token / 总 ms——即**摊销**，不是单题成本。

| 实验 | 总 token | 总 ms | 交付未被替换 | 可用 | 正确 | token/可用 | ms/可用 | token/正确 | ms/正确 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 02C-before C | 25,161 | 221,049 | 0 | 0 | 0 | n/a | n/a | n/a | n/a |
| 02C-after C | 32,137 | 214,136 | 0 | 0 | 0 | n/a | n/a | n/a | n/a |
| C0b C | 32,092 | 217,426 | 0 | 0 | 0 | n/a | n/a | n/a | n/a |
| C1 C | 26,582 | 460,617 | 4 | 1 | 1 | **26,582** | **460,617** | **26,582** | **460,617** |
| new-C1 C | 43,446 | 333,658 | 4 | 2 | 0 | **21,723** | **166,829** | n/a | n/a |
| A | 3,179 | 138,116 | 5 | 5 | 2 | **635.8** | **27,623** | **1,589.5** | **69,058** |
| M | 6,979 | 181,169 | 5 | 5 | 2 | **1,395.8** | **36,234** | **3,489.5** | **90,585** |
| B | 0 | 484 | n/a | 2 | 0 | **0.0** | **242.0** | n/a | n/a |

关键倍数：C1 每交付一个可用答案 26,582 token，是 A（635.8）的 **41.8 倍**；每正确一个 26,582 token，是 A（1,589.5）的 **16.7 倍**、M（3,489.5）的 **7.6 倍**。new-C1 每可用答案 21,723 token，且 0 正确。

同任务对齐（排除 B1 后的 4 题，C0b → C1）：C token +5.8%（25,116→26,582）、**时间 +105.4%**（137,046→281,509 ms）；A 与 M 的 token 完全不变（2,556 / 5,596），仅时延 ±3~6%。即 C1 的额外开销全部来自 Harness 自身。

---

## 3. 未知数（明确不计算）

- **供应商价格**：本地 Ollama，边际 API 价格为 0；没有账单，不做美元换算。
- **电力与硬件折旧**：未记录 GPU 秒、功耗、机器成本。
- **人工评审时间**：质量标签由主 Agent 阅读原始回答给出，非独立盲评，没有计时。
- **用户支付意愿 / 付费转化**：无任何真实用户付费数据。
- **缓存折扣与分词差异**：记录了 `cached_tokens`，但没有价格，未折算。
- **GPU 秒/token**：无遥测。

因此本文件只报告 **token、时间、质量** 与三者的比值，不报告"每 token 经济价值"。可测的经济价值为零。

---

## 4. 三个观察

**1. C 的成本主要是"重发指令"，不是"思考"。** C 的 prompt 占总 token 的 91.7%（02C-after 29,471/32,137）、91.4%（C1）、89.4%（new-C1）；A 仅 21.4%，M 64.2%。固定前缀约 5.9k token，而在**全部 21 条历史 C 记录里 `toolCalls=[]`**（新任务里只有 N5 调了 2 次工具）。也就是说 C 每行约 6,400 token 中约 5,900 是重复投递的 system prompt + 22 个工具 schema，本样本中没有任何一次工具调用去消费它。

**2. "更省 token"不等于更省资源，也不等于更好。** C1 的 token 比 C0 低 17%（26,582 vs 32,092），但同一批 4 题的时间是 C0 的 2.1 倍（281,509 vs 137,046 ms），换来的只是 1 个 PASS。C0 的 5 次拒答平均 6,418 token 只产出 176 个字符（约 182 token/字符）；C1 交付 2,512 字符、10.6 token/字符。token 计数下降掩盖了时延翻倍，而"每正确一个"仍是 26,582 token。

**3. 机制买到的是"交付"，不是"正确"。** C1 把 0/5 交付提升到 4/5 交付（每交付 6,645 token），但 4 个交付里只有 C2 正确；A1 的 800 万美元写成 8.00 美元、F2 的"96% 与 50% 不能同时成立"都通过了核验器。更强的对照是 A vs M：两者 5 题输出**逐字节相同**，M 却多花 3,800 token（6,979 vs 3,179，2.2 倍）和 43,053 ms（181,169 vs 138,116，1.3 倍），每正确答案从 1,589.5 涨到 3,489.5。当输出完全一致时，多出来的这部分开销的边际产出是 **0**。

---

## 5. 复现方法

```bash
cd /Users/yimingyang/.zcode/workspace/flowcredit-quant

# 1) 逐文件/逐条件聚合（只读）
python3 - <<'EOF'
import json
for f in ["agent/eval/reform02c/runs-local-before.json",
          "agent/eval/reform02c/runs-local.json",
          "agent/eval/reform02d/runs-c0b.json",
          "agent/eval/reform02d/runs-c1.json",
          "agent/eval/reform02c/runs-b1-0d6d951.json",
          "agent/eval/reform02d/runs-new-c1.json"]:
    d=json.load(open(f)); rows=d["runs"]
    for c in ("A","B","C","M"):
        toks=[(r.get(c) or {}).get("usage") or {} for r in rows]
        vals=[t.get("total_tokens") for t in toks if t.get("total_tokens")]
        ms=[(r.get(c) or {}).get("ms") for r in rows]
        if not vals and c=="B": print(f,c,len(rows),"tokens=0 (no model)",sum(ms),"ms"); continue
        print(f,c,len(rows),"rows,",len(vals),"with usage,",sum(vals),"tokens,",sum(ms),"ms")
EOF

# 2) 去重校验：runs-c0.json 必须与 02C after 完全相同
python3 -c "
import json
a=json.load(open('agent/eval/reform02c/runs-local.json'))
b=json.load(open('agent/eval/reform02d/runs-c0.json'))
print('duplicate:', json.dumps(a['runs'],sort_keys=True)==json.dumps(b['runs'],sort_keys=True))"

# 3) 质量标签不重算：抄 agent/eval/reform02c/REPORT.md §3/§4 与
#    agent/eval/reform02d/REPORT.md §7/§8/§10 的 PASS/PARTIAL/FAIL/NOT_RUN
```

规则：`usage` 为 null 的行从**分子中剔除**并在表中标出缺行；绝不按平均值补。ms 即使 `usage` 缺失也照录（如 C1-B1 的 179,108 ms 是中止时间，不是推理时间）。机器可读版本见 `agent/eval/discovery01/agent-efficiency.json`。

---

## 6. 有效性与边界

- n=5（历史五题）、n=4（新题）；单一 4B 本地模型；temperature 0；非盲评。
- A 与 M 在**每一道历史题**上都撞到 `max_tokens=500`（`finish_reason=length`），PARTIAL 部分来自截断而非推理能力。
- A1 的 C 延迟在相同输入上跨 4 次重跑为 72.0–138.3s（1.9 倍），单次 ms 比较噪声大；本文件的时延结论只用**同批多题合计**。
- 02D 报告里"新任务 60,261 token"包含 A + M + N8 重跑；**C 单独是 43,446**。两者不可混用。