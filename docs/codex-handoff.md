# FlowCredit — Codex 交接文档

**版本**：2026-12-06
**仓库**：https://github.com/Anhao1314/flowcredit （public）
**本地路径**：`/Users/yimingyang/.zcode/workspace/flowcredit-quant`
**当前提交**：`main` = `origin/main` = `7b69858`，代码无未提交修改，0 领先 / 0 落后；本文档为新增未跟踪文件
**给谁看**：接手本项目的 Codex。先读完这份，再读 `README.md`、`docs/agent-intro.md`、`docs/model-card.md`。

> **重要：仓库根的 `AGENTS.md` 停留在 2026-11-02 的旧静态演示站阶段，不代表当前 agent/quant 双栈架构。不要按它执行。** 当前架构与规则以本文件、README、`docs/agent-intro.md`、`docs/model-card.md` 为准；`AGENTS.md` 是待更新的历史文件。

> 本文档是 2026-12-06 的当前交接版本。`docs/agent-handoff.md` 是 2026-11-30 的上一版，状态数字（测试数、图谱节点数等）以本文档和实际运行结果为准。

---

## 1. 项目一句话

FlowCredit 是面向 **AI 算力经营者 / AI 原生业务** 的信用风险评估层：

> **agent 形式，确定性灵魂。** 大模型只负责收集、编排、解释；所有权威数字（TAI / CCI / 等级 / decision）由确定性纯函数产出；全链路指纹可审计；人说 yes 才生效。

对外定位：**Business Risk Intelligence**，已在 Finch 上架。仓库同时包含一条独立的确定性量化研究栈（`quant/`），两条线共享同一原则：**权威数字来自纯函数，模型只做注记。**

---

## 2. 当前状态（2026-12-06）

| 项 | 值 |
|---|---|
| 分支 / 提交 | `main` = `origin/main` = `7b69858`；代码无未提交修改，本文档未跟踪 |
| Agent 版本 | `0.4.3` |
| API | `flowcredit.api/v1.1` |
| 引擎 | `flowcredit.risk_result/v0.2.1`；intake `v0.3.1`；capital structure `v0.2.0` |
| 测试 | **395 agent + 164 quant**（按 `test()` 声明计数；`npm test` + `npm run test:quant`） |
| 最近 CI | `7b69858` 的 GitHub Actions run `46442981963` 成功；`573b543` run `45866082032` 成功 |
| 工具 / 意图 | 22 个确定性工具；8 个确定性意图 + 8 个语义意图；52 例离线意图评测 52/52 |
| 前端 | `/chat`，由 `agent/console/chat-build.js` 生成 `agent/console/chat.html`；Codex 式实时执行轨迹、三场景、裁决卡、追问 chips、流式 Markdown |
| 研究面板 | 12 家上市公司 × 24 季度 PIT；13 因子；多重检验校正后 2 个存活（`grossMarginPct`、`assetTurnoverX`） |
| 校准（事件标签） | 基准事件率 2.3%（Wilson 95% CI 0.8–6.6%）；Brier 0.022；LOO 0.023；walk-forward 测试半段 0 正例 → `insufficient positives`（不作证据） |
| 信用事件 | 严格信用事件 1 个（CORZ 破产）；`listing-deficiency` 合规通知 2 个（CIFR/MARA，只进入广义困境标签） |
| 治理事件 | 2 个 NVIDIA 8-K Item 5.02（2026-11-11 辞任 / 2026-11-22 复任）；独立 overlay，不参与校准 |
| 知识图谱 | **实际 47 节点 / 47 边 / 5 链**（`agent/knowledge/compute-graph.json`）；文档写的 56/48 与机器文件不一致，见第 7 节 |
| Finch | 已上架：`FlowCredit － Business Risk Intelligence`；公开 agent card 可访问 |
| 线上部署 | `external-alpha-v0.1.1`（旧版）；仓库 release 是 `external-alpha-v0.2.3`，升级是待执行的 operator action |
| 本地服务 | 8790 端口当前可能有旧进程；重启后才加载当前代码 |
| ZCode Sites | **未部署**：免费套餐站点配额 1/1，已被 FixAccept 占用；stage 在 `/tmp/flowcredit-zcode-stage`（临时，可能被清理） |

---

## 3. 不可违反的红线

1. **绝不读取、打印、提交、修改根目录 `.env`**；密钥只在 gitignored 的 `.env`；任何日志/回答不得回显密钥。启动时只允许 `set -a; . ./.env; set +a`，不要 `cat` / `echo`。
2. **仓库是 public**：不得提交密钥、受限市场数据、客户原始数据。
3. **agent 不持有任何下单/执行工具**；不碰真实资金；任何订单必须人工批准（架构级禁令，测试锁定）。
4. **LLM 永不写权威字段**（TAI / CCI / grade / decision / PD / limit）；规则、权重、标签模式变更 = 版本升级 + golden 重算 + 人工评审。
5. **不输出 PD / 预期损失 / 信用额度 / 批准结论**；不预测股价/市值。
6. **证据 fail-closed**：缺失字段如实列出，不插值、不估算、不补全；上传文件 ≠ 独立验证。
7. **标签不可变**：预测 FAIL 永久记录，不可改写；不可验证 ≠ 通过。
8. **git**：禁止 force push / 远端历史改写；分支保护要求 CI check `checks`；**提交/推送只在用户明确要求时做**。
9. **确定性核心、审计链、降级路径、诚实披露**是产品红线，不得为了“效果”弱化。
10. 每个文件头部的「不做什么」硬约束段不得删除或弱化；新增功能先写清边界。

---

## 4. 架构地图

### 4.1 请求链路

```text
/chat 前端
  → POST /api/v1/agent/ask 或 /ask/stream（SSE）
  → harness/risk-agent.js（有界循环，MAX_STEPS=4，重试 1）
  → llm/risk-model.js + risk-prompt.js（DeepSeek 调用与 prompt）
  → 意图层 risk-intents.js（8 确定性 + 8 语义 TF-IDF）
  → risk-tools.js（22 个确定性工具）
  → risk-core-v021.js / rules-v021.js（TAI / CCI / grade / fingerprint）
  → SSE: thinking / delta / reset / toolStart / tool / done
```

无模型、无 key、`modelConsent=false` 时：`/api/v1/agent/ask` 与 `/api/v1/chat` 走同一条确定性管线，行为恒定；LLM 是增强，不是依赖。

### 4.2 关键文件

| 路径 | 作用 |
|---|---|
| `agent/src/server.js` | HTTP 服务、路由、工具注册、`/chat`、`/health`、`/ready` |
| `agent/src/harness/risk-agent.js` | 有界 agent 循环、SSE、consent 门禁、失败降级 |
| `agent/src/risk-assistant.js` | 兼容 facade（re-export harness + prompt） |
| `agent/src/llm/` | LLM 层：DeepSeek client、prompt、协议 helper、评估注记 |
| `agent/src/risk-tools.js` | 22 个确定性工具 |
| `agent/src/workflows/` | 冻结工作流：公司快速评估、公开公司深挖、量化研究裁决；`GET/POST /api/v1/workflows` |
| `agent/src/risk-core-v021.js` | 引擎 v0.2.1 主入口（TAI/CCI/等级/指纹） |
| `agent/src/rules-v021.js` | 确定性规则与权重 |
| `agent/src/normalize-v021.js` / `validate-v021.js` | 19 字段白名单归一化 / 校验与缺失清单 |
| `agent/src/risk-intents.js` | 意图层 v0.2；TF-IDF 余弦阈值 0.45；工具家族约束 |
| `agent/src/connectors/` | `sec-edgar`（XBRL/CIK）、`sec-filings`（全文/事件核实）、`hkex`、`pdf-text`、`prices`、`evidence-pack`、`csv`、`contract` |
| `agent/src/research/` | `panel`、`merton`（DD，不输出 PD）、`labels`、`credit-events`、`governance-events`、`predictions`、`replay`、`calibration`、`multiple-testing` |
| `agent/src/knowledge/compute-graph.js` + `agent/knowledge/compute-graph.json` | 算力知识图谱加载/查询；实际 47 节点 / 47 边 / 5 链 |
| `agent/research/*.json` | 信用事件库、治理事件、预测账本、意图评测集 |
| `agent/core/` | 共享内核：tool registry、model gateway、session store、run record、audit |
| `agent/console/chat-build.js` | 生成 `agent/console/chat.html`；**改前端改这个文件，不要直接改生成的 HTML** |
| `quant/` | 量化研究栈（隔离区，禁止业务名）；`npm run check:quant` 检查 |
| `docs/model-card.md` | 对外口径：验证状态、用途边界、已知限制 |
| `docs/agent-intro.md` | 产品定位 + 22 工具完整表 |
| `docs/public-api-v1.md` | 公共 API 合约 |
| `docs/finch/` | Finch 合约、Listing、提交材料 |

### 4.3 22 个工具

`assess_prompt`, `assess_draft`, `what_if`, `validate_draft`, `extract_from_text`, `import_csv`, `attach_evidence`, `lookup_public_company`, `assess_public_company`, `fetch_public_commitments`, `verify_credit_events`, `query_governance_events`, `search_filing_texts`, `query_hkex_filings`, `build_research_panel`, `factor_report`, `build_scoring_model`, `replay_report`, `check_predictions`, `calibration_report`, `query_compute_knowledge`, `preset_draft`。

注意：22 个都是确定性工具，但“每个都带来源指纹”不成立——指纹/哈希只覆盖评估、证据和连接器子集；`validate_draft`、`preset_draft`、`calibration_report`、`factor_report` 等不返回来源指纹。写对外材料时不要泛化。

### 4.4 前端

- `/chat` 是单文件静态页，无框架、无 CDN、无构建依赖。
- `?demo=1` 会清空历史并打开 agent 模式；三张场景卡：Anthropic 算力承诺 / 示例运营商评估 / NVIDIA 公开财务。
- 实时轨迹的事件：`toolStart` → 运行中 spinner → `✓/✗` + 指标；研究注记也在思考链里。
- 重新构建：`cd agent && node console/chat-build.js`。
- `quant/console` 是量化控制台，和 `/chat` 是两条线；`npm run console` 会同时构建两者。

### 4.5 量化栈

- 链路：signal → guard → net-of-cost backtest → PSR/DSR adjudication → human promotion。
- 关键原则：研究工件不自动提升为生产规则；`build_scoring_model` 只是研究草案；不输出 PD。
- 隔离：`quant/` 不能出现 Anthropic 等业务名；`npm run check:quant` 失败会阻断 CI。

---

## 5. 怎么跑、怎么测

**环境**：Node `^22.19.0 || >=24.0.0`。

```bash
cd <repo-root>/agent
npm install
npm test                 # 当前应为 395/395
npm run test:quant       # 当前应为 164/164
npm run check            # syntax + typecheck + agent tests
npm run check:quant      # quant 隔离检查
npm run eval:agent       # 30 例离线 agent 评测
node scripts/intent-eval-once.mjs   # 52 例意图评测（不在 CI 中）
```

`npm run prompt-probe` 需要真实模型 key，走 LIVE 调用，不在 CI；不要在没有 key 时反复运行。

**启动服务**：

```bash
cd <repo-root>
set -a; . ./.env; set +a     # 不要 cat / echo / 提交 .env
cd agent
FC_PORT=8790 node src/server.js
```

验证：

```bash
curl -s http://127.0.0.1:8790/health
open http://127.0.0.1:8790/chat
```

**端点**：

- `POST /api/v1/agent/ask` / `/ask/stream`（agent 工具循环，Bearer 保护，若 `AUTH_ENABLED=true`）
- `POST /api/v1/chat`（纯确定性对话）
- `POST /api/v1/assess`（结构化 draft 直评，Finch 兼容 `{prompt}`）
- `GET /api/v1/schema`
- `GET /health` / `/ready`
- `GET /chat`（前端）

---

## 6. 当前量化研究结论（诚实口径）

2026-11-30 用真实 24 季度面板重跑（`calibration v0.2.0`）：

| 项 | 结果 |
|---|---|
| 覆盖 | 212 观测 / 129 计分 / 83 因缺债务现金 fail-closed 跳过 |
| 基准事件率 | 2.3%，Wilson 95% CI 0.8–6.6% |
| 分桶 | 551–650：3/88 = 3.4%（CI 1.2–9.5%）；≤550：0/19（CI 0–16.8%） |
| Brier | 样本内 0.022；LOO 0.023；基准参考 0.023 |
| 分解 | reliability 0、resolution 0、uncertainty 0.023（样本内、描述性） |
| Walk-forward | 训练 64 期含 3 正例，测试 65 期 0 正例 → `insufficient positives`，**不作证据** |
| 标签敏感性 | 严格 3 正例 / 广义 3 正例；CIFR/MARA 通知不在计分覆盖窗内 |
| 单调性 | 违反（≤550 → 551–650 事件率上升），如实披露，不做平滑 |

**对外只能说“可审计的评估”，不能说“已验证的预测”。** 3 个正例都是 CORZ 同一事件；样本没有统计意义；没有 PD/EL。

---

## 7. 已知问题与文档不一致（重要）

接手后先不要直接相信旧文档里的数字，按实际文件/运行结果核对：

1. **知识图谱计数不一致**：`agent/knowledge/compute-graph.json` 实际 **47 节点 / 47 边 / 5 链**；`docs/agent-handoff.md:74,112`、`docs/compute-knowledge-graph.md:4` 和 commit `fd63540` 的 message 写 **56 节点 / 48 边**。未找到 56/48 对应的数据版本。对外暂用 47/47/5，除非能把缺失节点补回并重新校验。
2. **测试数不一致**：当前 HEAD 实际 **395 agent + 164 quant = 559**；`573b543` 时是 **296 + 164 = 460**。`README.md:41,184` 还写 107/157——旧数字。以 `npm test` / `npm run test:quant` 输出为准。
3. **港交所连接器只到“公告/下载/筛查”**：PDF 数字提取未接线（`docs/agent-intro.md:47`）。不要把它写成“港交所财务数据已打通”。
4. **Finch 线上版本滞后**：README 写 live deployment `external-alpha-v0.1.1`，仓库 release `external-alpha-v0.2.3`；最新代码未部署。Finch 公开 agent card 的文案仍是 “on-chain business”，与当前“AI compute”定位不完全一致。
5. **“Finch 调用量 Top 5”没有仓库/公开页面证据**：公开 agent card 没有 ranking/usage 字段，Finch 首页没有单 Agent 调用量；这个说法只在对话里出现过。不要在代码、文档或对外材料里新增类似 claim。
6. **22 个工具并非都带来源指纹**：见 4.3。
7. **7 个 Prompt Probe 场景中只有 S5 是注入场景**；“7 类安全探针 0 失败”是文档口径，仓库没有原始运行日志，且该脚本不在 CI。
8. **52 例意图评测不在 CI**；CI 只跑 `eval:agent`（30 例）。52/52 是 2026-12-01 手动运行结果。
9. **`README.md` 的测试徽章/状态表长期未更新**；以 `npm test` / `npm run test:quant` 输出为准。
10. **`AGENTS.md` 过时**：不要按它执行；它需要后续重写。
11. **Python 不在当前主栈**：当前是 Node.js ESM；Python 只在归档 tag `archive-quant-python-2026-11` 的量化 harness 和早期静态演示服务器中出现。不要为了“补 Python”重写。
12. **TypeScript 只用于 `tsc` 类型检查**：`agent/tsconfig.json` 是 `allowJs` + `checkJs`，没有 `.ts` 源文件。

---

## 8. 部署 / 上架状态

- **Finch**：已上架，公开 agent card 可访问：`https://www.finchtech.ai/a2a/e96e9a01-50aa-4686-bd0e-1aa9cdfcf967/agent-card.json`。Listing 文案见 `docs/finch/LISTING.md`。Listing 日期/URL 在文档里仍写“待 operator 记录”。
- **Render**：线上服务 `https://flowcredit-api.onrender.com` 运行的是 `external-alpha-v0.1.1`；仓库有 Dockerfile 和 `docs/external-alpha-deployment.md`，升级是 operator action，需要 Render 凭据。
- **ZCode Sites**：2026-12-06 尝试部署 **完整 Agent 服务（确定性模式）**，stage 已构建并通过本地 `check`（HTTP 200），但免费套餐站点配额 **1/1** 已被 `FixAccept · 缺陷修复验收 Agent` 占用，部署返回 `3605 Account quota exceeded`，**未创建站点、未上传**。stage 在 `/tmp/flowcredit-zcode-stage`（临时）。若要重试：升级套餐，或明确同意覆盖现有站点，或改用 Render。
- ZCode Sites 不注入密钥，因此即使部署成功也只有确定性路径；LLM 编排需要 Render/其他支持 secret 的平台。

---

## 9. 待办 / 优先级

**P0（先做，避免对外口径继续漂移）**
1. 统一知识图谱计数：要么把 `compute-graph.json` 补到 56/48 并过加载器校验，要么把文档/commit 口径改成 47/47/5。二选一，需用户确认。
2. 统一测试数：更新 `README.md`、`docs/agent-intro.md` 到当前 395+164（或说明“截至某 commit”）。
3. 明确部署目标：Render 升级到 v0.2.3，还是继续等 ZCode Sites 配额；不要同时维护两套“线上”叙事。
4. 修正 Finch Listing/agent card 的定位文案（on-chain → AI compute），如果用户要更新线上 listing。

**P1（研究/数据）**
5. 死公司宇宙 / 20-F / IFRS 支持（当前幸存者偏差、ARBK 死数据）。
6. 承诺覆盖度 10-Q 表格抽取（当前 0/80，需人工模板评审）。
7. 因子稳健性 / 多重检验后的样本外验证。
8. HKEX PDF 文本/数字提取（当前只有公告/下载/筛查）。

**P2（工程/演示）**
9. 演示视频、前端细节（已有 `agent/console/chat-build.js` 和本地录制材料，录制文件不在仓库）。
10. `AGENTS.md` 重写为当前架构。
11. 部署持久化/审计落盘策略（当前审计写 `~/.flowcredit-agent/`，云端临时实例可能丢）。

---

## 10. 协作规矩（给 Codex）

1. **门禁流程**：baseline 报告 → 计划（≤20 行）→ 等用户确认 → 分步报告 → 最终检查清单。不要跳过确认直接大改。
2. **提交前**：`git status --short` 核对文件；不要漏 `git add`；不要提交 `.env`、stage、录制大文件、运行时日志。
3. **推送**：CI check 名是 `checks`；禁止 force push；网络失败可用 `git -c http.version=HTTP/1.1 push` 重试；推送后必须确认 `git log origin/main..HEAD` 为空，并等 CI 结果。注意：直接推 main 可能 bypass required check（管理员权限），仍需事后确认 CI 绿。
4. **测试失败**：如实报告输出，不要声称“应该没问题”。
5. **密钥**：根 `.env` 只看不用；启动前 `set -a; . ./.env; set +a`；绝不 `cat`/`echo`/提交。
6. **文件头**：「不做什么」硬约束段不得删除或弱化；新增功能先写清楚边界。
7. **文档口径**：对外只可说“可审计的评估”；不可说“已验证的预测”；不承诺准确率；不写没有产物的调用量/排名。
8. **研究工件**：`build_scoring_model` 等只是研究草案；不自动提升为生产规则；规则/权重/标签/意图阈值变更需版本升级 + golden 重算 + 人工评审。
9. **不要**引入 Python/TypeScript 重写、不要新增下单工具、不要用模型输出覆盖权威字段。

---

## 11. 第一天动作

1. 读：本文件 → `README.md` → `docs/agent-intro.md` → `docs/model-card.md` → `docs/public-api-v1.md`。
2. 查：`git status --short --branch`、`git log --oneline -6`，确认与 `origin/main` 同步。
3. 跑：`cd agent && npm test` + `npm run test:quant`，确认 395 + 164 全绿；记录实际数字。
4. 起服务：source `.env`（不要打印）→ `FC_PORT=8790 node src/server.js`；`/health` 的 harness 为 true；打开 `/chat` 发一条完整评估。
5. 读目标文件的「不做什么」段；涉及引擎/规则/标签/意图的改动，先出计划等用户确认。
6. 任何提交/推送前：问用户。

---

## 12. 一句话交接

这是一个“数字必须由确定性引擎说了算、模型只负责把评估做完”的项目；先守住红线，再谈功能。对外材料里的每个数字，先问“产物在哪”，再决定能不能写。
