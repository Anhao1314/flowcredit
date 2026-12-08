# FlowCredit REFORM 02 — Evaluation Corrections (v2)

**日期**：2026-12-09  
**目的**：在修改代码前，核对 `runs-2026-12-09.json` 与 REFORM 02 报告的差异。  
**原则**：只纠正分类与叙述，**不修改原始运行记录**。原始文件保持 `runs-2026-12-09.json` 不变。

---

## 1. 证据等级更正

REFORM 02 报告把本机 Ollama `fcode-qwen3-4b-16k` 的结果写成 `REAL_MODEL`。这不符合本轮定义的等级：

| 报告写法 | 应改为 | 原因 |
|---|---|---|
| `REAL_MODEL` | `REAL_MODEL_LOCAL` | 本机 4B 模型，非远程生产模型 |
| 远程 DeepSeek | `NOT_RUN` | 无密钥、无付费授权 |

`RUBRIC.md` 已升为 v2，v1 存档于 `RUBRIC-v1.md`，变更理由写入文件头。

---

## 2. 逐项失败分类更正

原始记录中的 `error: 23` 是 Node fetch 的 `ECONNRESET`/本地连接中断（Ollama 侧拒绝或超时断开），不是“模型回答错误”，也不是“服务端 504”。

| 任务 | 报告写法 | 实际记录 | 更正 |
|---|---|---|---|
| **A1** | C “504 超时” | `C.status=504, ms=120032` | 正确：服务端 120s 上限触发（`MODEL_TIMEOUT`） |
| **E1** | A “请求失败，C 失败” | `A.error=23, C.status=0, C.error=23` | 应为 `REQUEST_ERROR`（本地连接中断），不是“模型答错”；A/C 均无有效回答，**不能计入“回答错误”** |
| **E2** | A “正确拒答”，C “请求失败” | `A` 有完整回答；`C.status=0, error=23` | A 判定正确；C 为 `REQUEST_ERROR`，**不是 FAIL**，应计 `NOT_RUN` |
| **F2** | 表格标 C “仍待补资料”，成功案例又说 C 正确识别 | `C.status=200, answer="这笔评估仍待补资料…"` | **表格正确，成功案例错误**：C 没有识别 96% vs 50%，F2 的 C 是 FAIL；A 才是正确识别 |

**因此 REFORM 02 报告第 4 节“C 成功 4/11（A3、C1、F1、F2）”应更正为 3/11（A3、C1、F1）**，F2 不计入成功。

---

## 3. A/B/C 成功数重新统计

判定标准：任务要求的核心结论是否出现；`REQUEST_ERROR` 与 `MODEL_TIMEOUT` 不计入“回答正确/错误”，单列。

| 任务 | A 纯模型 | B 确定性 | C Agent |
|---|---|---|---|
| A1 | 框架正确，未给数字 → PARTIAL | 未计算 → FAIL | METHOD_TIMEOUT → NOT_RUN |
| A3 | 正确拒答 → PASS | 空模板 → FAIL | 正确拒答+列缺口 → PASS |
| B1 | 框架正确，未给 30,000h → PARTIAL | 空模板 → FAIL | invalid-input → FAIL |
| B2 | 识别未到期，未给结论 → PARTIAL | 空模板 → FAIL | invalid-input → FAIL |
| C1 | 正确指出缺数据 → PASS | 空模板 → FAIL | 正确拒答 → PASS |
| C2 | 正确区分法定/内部 → PASS | 只识别 98,000 → PARTIAL | 仍待补资料 → FAIL |
| D1 | 指出缺收入定义 → PASS | 误入 what-if → FAIL | 误入 what-if → FAIL |
| E1 | REQUEST_ERROR → NOT_RUN | 只识别回款率 → PARTIAL | REQUEST_ERROR → NOT_RUN |
| E2 | 正确拒答 → PASS | 空模板 → FAIL | REQUEST_ERROR → NOT_RUN |
| F1 | REQUEST_ERROR → NOT_RUN | 空模板 → FAIL | 正确拒答 → PASS |
| F2 | 正确判断 → PASS | 只识别 96% → PARTIAL | 仍待补资料 → FAIL |

**汇总（不含 NOT_RUN）**：

| 条件 | PASS | PARTIAL | FAIL | NOT_RUN |
|---|---|---|---|---|
| A | 5 | 3 | 0 | 3 |
| B | 0 | 3 | 8 | 0 |
| C | 3 | 0 | 5 | 3 |

**更正结论**：A 在“开放式/概念性”任务上明显强于 C；C 的优势集中在“需要拒绝无依据预测 + 列出真实缺口”的三项。REFORM 02 报告“C 成功 4/11”高估了一次（F2）。

---

## 4. 输入与证据一致性

- 11 个任务的 A/B/C 使用同一 prompt 文本；B/C 共享同一服务端证据源（SEC/本机）。
- 但 A 无工具，B/C 有工具，**信息获取权限不同**，不是严格同证据对照；报告已声明，但表格未逐任务标注。
- 未完成盲评：11 个任务由主代理直接读原始回答判定，**没有独立评分者**。REFORM 02 的“盲测 8 个”只是任务设计盲测，不是评分盲测。

**更正**：REFORM 02 应标记为“探索性实验”，不得称为完整 Benchmark。

---

## 5. 对 REFORM 02B 的含义

1. Harness 的负增量是真实的，但**只在 C 有工具却未触发/误触发时**出现（B1、B2、D1、C2、F2）。
2. A 的“更好”部分是**无工具时的语言框架能力**，不代表它的事实或计算更可靠；A 的 D1、C2 也没有给出可复算数字。
3. 因此 02B 的验收必须同时看：**正确结果是否被保留**（投递层）与**工具是否被正确选择**（工具语义/上下文）。