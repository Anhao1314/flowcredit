# Railway 部署（FlowCredit → Finch）

**目标**：把 FlowCredit Agent 作为 Docker 服务部署到 Railway，得到公网 HTTPS，再切到 Finch P4 listing。
**日期**：2026-12-08

> Railway 从 Git 仓库拉代码。部署前确认根 `Dockerfile` 已推送到远端分支；否则 Railway 构建的是旧代码。

## 1. 服务配置

Railway 默认使用**仓库根目录**作为 build context。根目录已有 `Dockerfile` / `railway.json` / `.dockerignore`，直接选仓库即可：

| 项 | 值 |
|---|---|
| Root Directory | 仓库根目录（默认，留空） |
| Builder | Dockerfile |
| Dockerfile Path | `Dockerfile`（根 `railway.json` 已声明） |
| Healthcheck Path | `/health` |
| Healthcheck Timeout | 60s |
| Public Networking | Generate Domain（HTTPS） |

若更愿意只上传 `agent/`，也可把 Root Directory 设为 `agent`，Dockerfile Path 用 `Dockerfile`（`agent/railway.json`）。两种方式镜像内容一致。

Railway 的 Config-as-Code 已标记 deprecated（可用到 2027-01-01），若控制台不读取 `railway.json`，按上表手动设置 Builder / Dockerfile Path / Healthcheck。

### 部署失败排查

若 Railway 报 `Dockerfile not found`、`package.json not found` 或构建后健康检查失败：

1. 确认 **Root Directory 与 Dockerfile 所在层级一致**：根目录部署用根 `Dockerfile`；`agent/` 部署用 `agent/Dockerfile`。
2. 确认仓库里已包含根 `Dockerfile`（本文件同批改动）；旧提交只有 `agent/Dockerfile`，根目录部署会失败。
3. Build Logs 里若出现 Nixpacks 而不是 Docker，手动把 Builder 改成 Dockerfile。
4. 健康检查失败先看 Deploy Logs 是否监听 `0.0.0.0`、端口是否取 Railway 注入的 `PORT`；Dockerfile 已设 `HOST=0.0.0.0`。
5. 运行用户是 `node`；Volume 权限问题见第 2 节末尾。

## 2. 环境变量

必填：

```text
HOST=0.0.0.0
AUTH_ENABLED=true
FLOWCREDIT_API_KEY=<至少 16 字符，Finch Bearer>
PUBLIC_DEMO_ENABLED=true
TRUST_PROXY=true
```

公开演示限流（可选，默认值如下）：

```text
PUBLIC_DEMO_MAX_REQUESTS=20
PUBLIC_DEMO_DAILY_MAX=200
```

`TRUST_PROXY=true` 让限流按 `X-Forwarded-For` 的真实客户端 IP 计；Railway 前面有代理，不设会让所有访客共享同一个限流桶。公网页面只调用 `POST /api/web/finch`，该入口只走确定性路由，浏览器不接触 `FLOWCREDIT_API_KEY`。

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
# data.answer + data.status=tool-result（Finch 平台用这条带 Bearer 的路径）

curl -s -X POST https://<domain>/api/web/finch \
  -H 'Content-Type: application/json' \
  -d '{"content":[{"type":"text","text":"帮我查一下 CoreWeave 的收入"}]}'
# 200：公网页面用的同源代理路径，不需要 Bearer；只走确定性路由

curl -s https://<domain>/api/v1/workflows
# 200：列出 3 条冻结工作流（公开目录）

curl -s -X POST https://<domain>/api/v1/workflows/company-quick-assessment \
  -H 'Authorization: Bearer <FLOWCREDIT_API_KEY>' \
  -H 'Content-Type: application/json' \
  -d '{"company":"CoreWeave"}'
# 200：工作流执行（Bearer 保护）

curl -s https://<domain>/ -o /dev/null -w '%{http_code}\n'
# 200：返回动画头像聊天页（/site/index.html）

curl -s https://<domain>/finch-chat -o /dev/null -w '%{http_code}\n'
# 200：页面本身公开；页面请求走 /api/web/finch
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
- 公网 `/finch-chat` 固定确定性路由，不需要 `DEEPSEEK_API_KEY`；只有 localhost 的「本地实时」模式和显式带模型 headers 的 `/api/v1/finch` 调用才需要 DeepSeek。
- 公开演示入口按 IP 限流；如果 `TRUST_PROXY` 未开，Railway 代理后所有访客会共享同一个限流桶。
- 公网入口不暴露 API Key；不要把 `FLOWCREDIT_API_KEY` 写进 HTML、JS 或任何前端构建产物。
- 当前根 `Dockerfile` 与 `agent/Dockerfile` 均已修正 `HOST=0.0.0.0`、`research/`、`knowledge/` 复制，并提供 `/` 页面；根镜像本地 `docker build` 已通过，容器内 `/health`=200、`/`=200、`/finch-chat`=200、`/api/v1/finch` 返回 CoreWeave 收入。
- 若部署的是旧提交，Railway 仍会按旧镜像失败；必须等根 Dockerfile 这一批改动进入远端分支后再部署。
