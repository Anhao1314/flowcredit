# Railway 部署（FlowCredit → Finch）

**目标**：把 `agent/` 作为 Docker 服务部署到 Railway，得到公网 HTTPS，再切到 Finch P4 listing。
**日期**：2026-12-08

> Railway 从 Git 仓库拉代码。当前工作区的 finch/Railway 改动尚未 commit/push；先提交并推送，否则 Railway 构建的是旧代码。

## 1. 服务配置

| 项 | 值 |
|---|---|
| Root Directory | `agent` |
| Builder | Dockerfile |
| Dockerfile Path | `Dockerfile`（`agent/railway.json` 已声明） |
| Healthcheck Path | `/health` |
| Healthcheck Timeout | 60s |
| Public Networking | Generate Domain（HTTPS） |

`agent/railway.json` 已写好；Railway 的 Config-as-Code 已标记 deprecated（可用到 2027-01-01），若控制台不读取，按上表手动设置。

## 2. 环境变量

必填：

```text
HOST=0.0.0.0
AUTH_ENABLED=true
FLOWCREDIT_API_KEY=<至少 16 字符，Finch Bearer>
```

可选 LLM：

```text
DEEPSEEK_API_KEY  # 由平台 secret 注入
DEEPSEEK_BASE_URL=https://api.deepseek.com
FC_AGENT_MODEL=deepseek-chat
```

持久化（可选；需要 Volume 挂到 `/runtime`）：

```text
FC_AGENT_AUDIT_DIR=/runtime/audit
FC_ASSESSMENT_CASE_DIR=/runtime/cases
FC_RESEARCH_HISTORY_DIR=/runtime/research
```

注意：Dockerfile 以 `node` 用户运行；Railway Volume 挂载点若归 root，`node` 可能无法写。遇到权限错误时，要么把 Volume 挂到可写路径，要么设置 `RAILWAY_RUN_UID=0`，要么先不挂 Volume（审计/草稿会随实例丢失）。

## 3. 部署后验证

```bash
curl -s https://<domain>/health
# 200；llm.enabled/available 取决于是否配了 DEEPSEEK_API_KEY

curl -s -X POST https://<domain>/api/v1/finch \
  -H 'Authorization: Bearer <FLOWCREDIT_API_KEY>' \
  -H 'Content-Type: application/json' \
  -d '{"content":[{"type":"text","text":"帮我查一下 CoreWeave 的收入"}]}'
# data.answer + data.status=tool-result

curl -s https://<domain>/finch-chat -o /dev/null -w '%{http_code}\n'
# 开了 AUTH_ENABLED 后页面没有 token 会 401；Finch 只用 API，不影响
```

## 4. Finch 切换

| Finch 字段 | 值 |
|---|---|
| Invocation URL | `https://<domain>/api/v1/finch` |
| Health URL | `https://<domain>/health` |
| Input schema | `agent/contracts/finch-chat-input.schema.json` |
| Output schema | `agent/contracts/finch-chat-output.schema.json` |
| Schema discovery | `https://<domain>/api/v1/finch/schema` |
| Authentication | Bearer（Finch 侧保存 credential） |
| Timeout | 建议 30–120s；研究类回放/校准可能 10s+ |

还需要：

- MP4/WebM 头像视频 ≤20MB
- 对目标 draft version 跑通 Finch live contract test
- 把现有 listing 从旧 `/api/v1/assess` 切到新 composer 契约
- 确认 Finch 是否转发 `X-FlowCredit-Session`；不转发则 P4 仍是单轮

## 5. 已知限制

- P4 是同步单次 JSON，没有 SSE/thinking/tool trace。
- Railway 重启/重新部署会丢容器内审计和草稿，除非 Volume 持久化。
- `/finch-chat` 页面固定要求模型编排；如果 `DEEPSEEK_API_KEY` 未配置，页面会返回 503，但 Finch API 的确定性路径仍可用。
- 当前镜像已修正 `HOST=0.0.0.0`、`research/`、`knowledge/` 复制；本地 `docker build` 已通过，容器内 `/health`=200、`/finch-chat`=200、`/api/v1/finch` 返回 CoreWeave 收入。