/*
 * agent/console/chat-build.js — 独立对话前端生成器（只有一个对话区）。
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 单文件静态页：无框架、无 CDN、无构建依赖；JS 全内联 ES5 风格。
 *   2. 页面只有对话区：无仪表盘、无导航、无 Paper、无历史侧栏。
 *   3. 后端端点 = 业务 agent 同源（/chat 与 API 同在 8790）：确定性走
 *      /api/finch/assess（一次性 JSON），agent 模式走 /api/v1/agent/ask/stream
 *      （SSE：delta/tool/reset/done）；不接触公网凭证。
 *      （2026-11-18 前端归一后修订：原先的 console 代理已随重复页删除。）
 *   4. 与 index.html 共用同一套 Kimi 设计令牌，但独立生成（byte-stable：无时钟）。
 * 输出：agent/console/chat.html
 */
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

const css = `
:root{--bg:#f7f7f8;--card:#fff;--card2:#f2f2f4;--text:#1a1a1e;--muted:#6e6e73;--faint:#8e8e93;--border:#e6e6ea;--border-strong:#d8d8de;--track:#e8e8ec;--hover:#f0f0f2;--user-bubble:#e8e8ec;--accent:#2e5cf6;--good:#2e9e5b;--bad:#dd4b4f;--warn:#d99118;--shadow:0 1px 3px rgba(20,21,26,.08);--shadow-lg:0 10px 30px rgba(20,21,26,.06)}
@media (prefers-color-scheme:dark){:root{--bg:#0d0d0f;--card:#17171a;--card2:#1f1f23;--text:#f2f2f4;--muted:#a0a0a8;--faint:#6e6e76;--border:#2a2a2f;--border-strong:#3a3a41;--track:#2a2a2f;--hover:#1f1f23;--user-bubble:#2a2a2f;--shadow:0 1px 3px rgba(0,0,0,.4);--shadow-lg:0 10px 30px rgba(0,0,0,.35)}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.62 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB",sans-serif;height:100vh;display:flex;flex-direction:column}
header{display:flex;align-items:center;gap:10px;padding:14px 24px;border-bottom:1px solid var(--border)}
.brand{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:750;letter-spacing:-.02em}
.brand .dot{width:11px;height:11px;border-radius:50%;background:var(--accent);align-self:flex-start;margin-top:4px}
.brand-sub{color:var(--muted);font-size:12px}
.mode-label{margin-left:auto;font-size:12px;color:var(--muted);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.thread{flex:1;overflow:auto;display:flex;flex-direction:column;gap:14px;padding:26px 24px 14px;max-width:820px;margin:0 auto;width:100%}
.empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding-bottom:40px}
.wordmark{font-size:40px;font-weight:800;letter-spacing:-1.1px;display:flex;align-items:center;gap:7px;line-height:1}
.wordmark .dot{width:13px;height:13px;border-radius:50%;background:var(--accent);align-self:flex-start;margin-top:7px}
.wordmark-sub{color:var(--muted);font-size:13px}
.msg{max-width:78%;border-radius:18px;padding:10px 14px;white-space:pre-wrap;font-size:14px}
.msg.user{align-self:flex-end;background:var(--user-bubble);color:var(--text)}
.msg.assistant{align-self:flex-start;background:transparent;padding:6px 0}
.msg code{background:var(--card2);border:1px solid var(--border);border-radius:6px;padding:1px 5px;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.cites{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.badge{display:inline-flex;align-items:center;gap:5px;padding:1px 9px;border-radius:999px;border:1px solid var(--border);background:var(--card);font-size:11px;color:var(--muted)}
.badge-good{color:var(--good);border-color:rgba(46,158,91,.30);background:rgba(46,158,91,.08)}
.badge-bad{color:var(--bad);border-color:rgba(221,75,79,.30);background:rgba(221,75,79,.07)}
.badge-warn{color:#a16c0c;border-color:rgba(217,145,24,.35);background:rgba(217,145,24,.10)}
.badge-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px}
.diag{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
.raw{margin-top:8px;font-size:11px;color:var(--muted)}
.raw summary{cursor:pointer;user-select:none}
.raw pre{max-height:220px;overflow:auto;background:var(--card2);border:1px solid var(--border);border-radius:10px;padding:9px 11px;font-size:10.5px;line-height:1.5;white-space:pre-wrap;word-break:break-all;margin:6px 0 0}
.tool-live{display:flex;align-items:center;gap:8px;padding:6px 10px;margin:6px 0;border:1px solid #e2e2e2;border-radius:8px;font-size:12px;color:#555;background:#fafafa;overflow:hidden}
.tool-live.running{background:#f4f6f8}
.tool-live.failed{border-color:#e5b0b0;color:#a33}
.tool-spinner{width:12px;height:12px;border:2px solid #ccc;border-top-color:#555;border-radius:50%;animation:tspin .8s linear infinite;display:inline-block;flex:none}
@keyframes tspin{to{transform:rotate(360deg)}}
.tool-live-name{font-weight:600;font-family:ui-monospace,monospace;flex:none}
.tool-live-args{max-width:380px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#999;font-family:ui-monospace,monospace}
.tool-live-summary{color:#666;margin-left:auto;font-family:ui-monospace,monospace;white-space:nowrap}
.tool-live-mark{font-weight:700;flex:none}
.artifacts{display:flex;flex-direction:column;gap:8px;margin-top:10px;width:100%}
.artifact{border:1px solid var(--border);border-radius:12px;background:var(--card);padding:10px 12px}
.artifact-head{display:flex;align-items:center;gap:8px;margin-bottom:7px}
.artifact-dot{width:7px;height:7px;border-radius:50%;background:var(--accent);flex-shrink:0}
.artifact-dot.bad{background:var(--bad)}
.artifact-title{font-size:12px;font-weight:600}
.artifact-tool{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10px;color:var(--faint)}
.artifact-grid{display:flex;flex-wrap:wrap;gap:6px 18px}
.artifact-kv{font-size:11.5px;color:var(--muted);line-height:1.5}
.artifact-kv b{color:var(--text);font-weight:600;font-variant-numeric:tabular-nums}
.artifact-note{font-size:10.5px;color:var(--faint);margin-top:6px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;word-break:break-all}
.composer-wrap{padding:0 24px 18px}
.composer{background:var(--card);border:1px solid var(--border);border-radius:24px;box-shadow:var(--shadow-lg);padding:12px 16px 10px;margin:0 auto;width:100%;max-width:820px}
.composer:focus-within{border-color:var(--border-strong)}
.composer textarea{width:100%;border:none;outline:none;resize:none;background:transparent;color:var(--text);font:inherit;font-size:14px;min-height:46px}
.composer textarea::placeholder{color:var(--faint)}
.composer-row{display:flex;align-items:center;gap:10px;margin-top:6px}
.consent-pill{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);background:var(--card2);border:1px solid var(--border);border-radius:999px;padding:5px 11px;cursor:pointer}
.consent-pill input{accent-color:var(--accent);margin:0}
.model-label{margin-left:auto;font-size:12px;color:var(--muted);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.send-circle{width:34px;height:34px;border-radius:50%;border:none;background:var(--text);color:var(--bg);font-size:15px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:opacity .15s}
.send-circle:disabled{background:var(--track);color:var(--faint);cursor:not-allowed}
.quick-chips{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:12px auto 0;max-width:820px;width:100%;padding:0 24px}
.quick-chip{border:1px solid var(--border);background:var(--card);border-radius:999px;padding:7px 14px;font-size:12.5px;color:var(--text);cursor:pointer;box-shadow:var(--shadow)}
.quick-chip:hover{background:var(--card2)}
.hint{font-size:11.5px;color:var(--muted);margin:10px auto 14px;max-width:820px;width:100%;text-align:center;padding:0 24px}
.finch-reset{color:var(--accent);cursor:pointer;background:none;border:none;font-size:11.5px;padding:0;margin-left:8px}
.live-meta{font-size:11px;color:var(--faint);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;margin-bottom:5px}
.live-body{white-space:pre-wrap}
.think{margin:0 0 7px;color:var(--muted)}
.think summary{cursor:pointer;user-select:none;font-size:10.5px;color:var(--faint);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.think pre{white-space:pre-wrap;background:var(--card2);border:1px solid var(--border);border-radius:10px;padding:8px 10px;font-size:10.5px;line-height:1.55;max-height:200px;overflow:auto;margin:6px 0 0;color:var(--muted)}
.think-body{background:var(--card2);border:1px solid var(--border);border-radius:10px;padding:8px 10px;margin:6px 0 0;max-height:240px;overflow:auto}
.think-line{font-size:10.5px;line-height:1.55;white-space:pre-wrap;color:var(--muted)}
.think-line + .think-line{margin-top:4px}
.think-line.research{color:var(--text);border-left:2px solid var(--accent);padding-left:8px;margin:4px 0}
.think-tag{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:9.5px;color:var(--accent);letter-spacing:.03em;margin-right:4px}
/* Agent trace：Codex / Claude Code 风格执行轨迹 */
.trace-body{max-height:280px;overflow:auto;padding:2px 0}
.trace-step{display:flex;gap:8px;align-items:flex-start;padding:5px 0;position:relative}
.trace-step + .trace-step{border-top:1px dashed var(--border)}
.trace-rail{width:14px;display:flex;justify-content:center;flex:none;padding-top:2px}
.trace-icon{width:13px;height:13px;border-radius:50%;border:1px solid var(--border-strong);display:flex;align-items:center;justify-content:center;font-size:9px;line-height:1;color:var(--faint);background:var(--card);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.trace-step.running .trace-icon{border-color:var(--accent);color:var(--accent);box-shadow:0 0 0 3px rgba(46,92,246,.10)}
.trace-step.done .trace-icon{background:rgba(46,158,91,.10);border-color:rgba(46,158,91,.35);color:var(--good)}
.trace-step.failed .trace-icon{background:rgba(221,75,79,.08);border-color:rgba(221,75,79,.35);color:var(--bad)}
.trace-spinner{width:9px;height:9px;border:1.5px solid rgba(46,92,246,.25);border-top-color:var(--accent);border-radius:50%;animation:tspin .8s linear infinite;display:inline-block}
.trace-main{flex:1;min-width:0}
.trace-label{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:var(--text);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;line-height:1.4}
.trace-kind{font-size:9px;font-weight:400;color:var(--faint);letter-spacing:.04em;text-transform:uppercase}
.trace-time{margin-left:auto;font-size:9.5px;color:var(--faint);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-weight:400;white-space:nowrap}
.trace-detail{font-size:10.5px;color:var(--muted);line-height:1.5;margin-top:2px;white-space:pre-wrap;word-break:break-word;max-height:110px;overflow:auto}
.trace-step.research .trace-label{color:var(--accent)}
.trace-step.research .trace-main{border-left:2px solid rgba(46,92,246,.5);padding-left:8px;margin-left:-2px}
.trace-step.route .trace-label{color:var(--muted)}
.trace-step.reasoning .trace-detail{color:var(--muted)}
.trace-step.answer .trace-label{color:var(--text)}
.caret{display:inline-block;width:6px;height:13px;background:var(--accent);vertical-align:-2px;margin-left:2px;animation:fc-blink 1s steps(2,start) infinite}
@keyframes fc-blink{to{visibility:hidden}}
/* Q 版助手（与 console 同一套生成器与状态机；每实例独立渐变 id，避免冲突） */
.bot-avatar{display:inline-block;flex-shrink:0;filter:drop-shadow(0 3px 8px rgba(61,125,255,.28))}
.bot-avatar svg{display:block}
.bot-avatar .eye{transform-box:fill-box;transform-origin:center;animation:avatar-blink 4.6s infinite}
.bot-avatar.idle{animation:avatar-float 3.6s ease-in-out infinite}
.bot-avatar.think .eye{animation:avatar-look 1.5s ease-in-out infinite}
.bot-avatar.think{animation:avatar-float 1.1s ease-in-out infinite;filter:drop-shadow(0 0 12px rgba(90,140,255,.65))}
.bot-avatar.alert .eye{transform:scale(1.15,1.3);animation:none}
.bot-avatar.alert{filter:drop-shadow(0 0 12px rgba(90,140,255,.7))}
.bot-avatar.happy .eye{transform:scaleY(.42) translateY(3.5px);animation:none}
.bot-avatar.happy{animation:avatar-bounce .5s ease-in-out 2;filter:drop-shadow(0 0 12px rgba(90,140,255,.6))}
@keyframes avatar-blink{0%,91%,100%{transform:scaleY(1)}94%,97%{transform:scaleY(.1)}}
@keyframes avatar-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-2.5px)}}
@keyframes avatar-look{0%,100%{transform:translate(0,0)}50%{transform:translate(1.5px,-2.5px)}}
@keyframes avatar-bounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
.msg-row{display:flex;gap:9px;align-items:flex-start;width:100%}
.msg-row .msg{max-width:78%;min-width:0}
body.has-messages #chips{display:none}
#research-form label{display:grid;gap:4px;font-size:12px;color:var(--muted)}
#research-form .research-data{font-size:12px;width:100%;color:var(--text)}
#research-form textarea{width:100%;box-sizing:border-box;background:var(--card);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:8px;font:inherit}
#research-form input{font:inherit;padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--card);color:var(--text);max-width:100%}
/* Markdown 渲染（答案专用；用户消息仍按纯文本） */
.md{white-space:normal}
.md p{margin:0 0 8px}
.md p:last-child{margin-bottom:0}
.md h1,.md h2,.md h3,.md h4{margin:10px 0 6px;line-height:1.35;font-weight:700}
.md h1{font-size:17px}.md h2{font-size:15.5px}.md h3{font-size:14px}.md h4{font-size:13.5px}
.md ul,.md ol{margin:4px 0 8px;padding-left:20px}
.md li{margin:2px 0}
.md code{background:var(--card2);border:1px solid var(--border);border-radius:5px;padding:1px 4px;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.md pre{background:var(--card2);border:1px solid var(--border);border-radius:10px;padding:9px 11px;overflow:auto;margin:6px 0 8px}
.md pre code{border:none;background:none;padding:0;font-size:11.5px;line-height:1.55;white-space:pre}
.md blockquote{margin:6px 0;padding:2px 0 2px 10px;border-left:2px solid var(--border-strong);color:var(--muted)}
.md .md-table{overflow:auto;margin:6px 0 8px}
.md table{border-collapse:collapse;width:100%;font-size:12px}
.md th,.md td{border:1px solid var(--border);padding:5px 8px;text-align:left;vertical-align:top}
.md th{background:var(--card2);font-weight:600}
.md a{color:var(--accent);text-decoration:none}
.md hr{border:none;border-top:1px solid var(--border);margin:10px 0}
/* 裁决卡 */
.verdict-card{padding:14px 16px;border-color:var(--border-strong);box-shadow:var(--shadow)}
.verdict-head{display:flex;align-items:center;gap:8px;margin-bottom:10px}
.verdict-title{font-size:12px;font-weight:600}
.verdict-hero{display:flex;align-items:flex-end;gap:20px;flex-wrap:wrap;margin-bottom:12px}
.verdict-stat{display:flex;flex-direction:column;gap:3px}
.verdict-stat-label{font-size:10px;color:var(--faint);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.05em}
.verdict-cci{font-size:36px;line-height:1;font-weight:750;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.verdict-tai{font-size:18px;font-weight:650;font-variant-numeric:tabular-nums}
.verdict-grade{display:inline-flex;align-items:center;justify-content:center;min-width:44px;height:44px;border-radius:13px;font-size:21px;font-weight:750;border:1px solid var(--border);background:var(--card2)}
.verdict-grade.grade-a{color:#1f7a45;border-color:rgba(46,158,91,.35);background:rgba(46,158,91,.10)}
.verdict-grade.grade-b{color:#a16c0c;border-color:rgba(217,145,24,.35);background:rgba(217,145,24,.10)}
.verdict-grade.grade-c,.verdict-grade.grade-d{color:var(--bad);border-color:rgba(221,75,79,.35);background:rgba(221,75,79,.08)}
.verdict-dims{display:flex;flex-direction:column;gap:6px;margin:10px 0 12px}
.dim-row{display:grid;grid-template-columns:70px 1fr 40px;align-items:center;gap:8px;font-size:11.5px;color:var(--muted)}
.dim-name{white-space:nowrap}
.dim-track{height:6px;border-radius:999px;background:var(--track);overflow:hidden}
.dim-fill{height:100%;border-radius:999px;background:var(--accent);transition:width .35s ease}
.dim-fill.good{background:var(--good)}
.dim-fill.warn{background:var(--warn)}
.dim-fill.bad{background:var(--bad)}
.dim-score{text-align:right;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--text);font-variant-numeric:tabular-nums}
.verdict-evidence{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border);font-size:11.5px;color:var(--muted)}
.verdict-evidence b{color:var(--text);font-variant-numeric:tabular-nums}
.verdict-decision{margin-left:auto;padding:2px 9px;border-radius:999px;font-size:10.5px;border:1px solid var(--border);background:var(--card2);white-space:nowrap}
.verdict-decision.warn{color:#a16c0c;border-color:rgba(217,145,24,.35);background:rgba(217,145,24,.10)}
.verdict-decision.good{color:var(--good);border-color:rgba(46,158,91,.30);background:rgba(46,158,91,.08)}
.verdict-decision.bad{color:var(--bad);border-color:rgba(221,75,79,.30);background:rgba(221,75,79,.08)}
.verdict-note{margin-top:8px;font-size:10.5px;color:var(--faint);line-height:1.5}
.verdict-fp{margin-top:8px;font-size:10.5px;color:var(--faint);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.verdict-fp summary{cursor:pointer;user-select:none}
.verdict-fp code{display:block;margin-top:4px;word-break:break-all;color:var(--muted)}
/* 追问 chips */
.followups{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0 35px}
.followup{border:1px solid var(--border);background:var(--card);border-radius:999px;padding:5px 12px;font-size:12px;color:var(--text);cursor:pointer;box-shadow:var(--shadow)}
.followup:hover{background:var(--card2)}
`;

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>FlowCredit · Business Risk Intelligence</title>
<style>${css}</style>
</head>
<body>
<header>
  <div class="brand"><span id="brand-avatar"></span>FlowCredit</div>
  <div class="brand-sub">AI 算力经营研究</div>
  <span class="mode-label" id="mode-label">确定性模式 · 无模型调用</span>
</header>
<div class="thread" id="thread">
  <div class="empty" id="empty">
    <div class="wordmark"><span id="empty-avatar"></span>FlowCredit<span class="dot"></span></div>
    <div class="wordmark-sub">从一家公司的一个经营问题开始</div>
  </div>
</div>
<form id="research-form" class="quick-chips">
  <label>公司 <input name="company" required maxlength="120" placeholder="CoreWeave"></label>
  <label>报告期末 <input name="period" type="date" required title="报告期末"></label>
  <label>经营问题 <input name="question" required maxlength="2000" placeholder="收入增长了，现金为何更紧？"></label>
  <details class="research-data"><summary>附上经营账簿（JSON）</summary>
    <textarea name="operatingData" rows="4" maxlength="40000" aria-label="经营账簿 JSON" placeholder="粘贴 USD 分口径的经营账簿 JSON"></textarea>
  </details>
  <label title="向模型发送问题和候选补证项，原始账簿不发送"><input name="modelConsent" type="checkbox"> 允许模型选择下一项补证</label>
  <span id="research-status" role="status"></span>
  <button class="quick-chip" type="button" id="research-resume">载入上次研究</button>
  <button class="quick-chip" type="button" id="research-new">新建研究</button>
  <button class="quick-chip" type="submit">提交本期材料</button>
</form>
<div class="quick-chips" id="chips">
  <button class="quick-chip" type="button" data-company="CoreWeave" data-question="收入增长有没有转化成经营现金流？">收入与现金流</button>
  <button class="quick-chip" type="button" data-company="CoreWeave" data-question="新增算力承诺会给现金流带来什么压力？">算力承诺与现金压力</button>
</div>
<div class="composer-wrap">
  <div class="composer">
    <textarea id="input" rows="2" placeholder="信用风险评估：描述业务或粘贴结构化数据…"></textarea>
    <div class="composer-row">
      <label class="consent-pill" title="仅用于下面的信用评估输入。经营研究从上方表单发起。"><input type="checkbox" id="consent"> 信用评估使用 Agent</label>
      <span class="model-label" id="consent-label">确定性模式 · 无模型调用</span>
      <button id="send" class="send-circle" disabled title="发送">↑</button>
    </div>
  </div>
</div>
<div class="hint">
  Enter 发送 · Shift+Enter 换行 · 聊天记录保存在本机浏览器
  <button class="finch-reset" id="reset" type="button">清空会话</button>
</div>
<script>
(function () {
  var thread = document.getElementById("thread");
  var empty = document.getElementById("empty");
  var input = document.getElementById("input");
  var sendBtn = document.getElementById("send");
  var chips = document.getElementById("chips");
  var reset = document.getElementById("reset");
  var consent = document.getElementById("consent");
  var consentLabel = document.getElementById("consent-label");
  var modeLabel = document.getElementById("mode-label");
  var researchIdentity = null;
  try { researchIdentity = JSON.parse(localStorage.getItem("fc.research.identity.v1") || "null"); } catch {}
  var researchStatus = document.getElementById("research-status");
  function saveResearchIdentity(value) {
    researchIdentity = value;
    try {
      if (value) localStorage.setItem("fc.research.identity.v1", JSON.stringify(value));
      else localStorage.removeItem("fc.research.identity.v1");
    } catch {}
    researchStatus.textContent = value ? "研究版本 " + value.revision : "新研究";
  }
  function researchResult(data) {
    if (data.researchId) saveResearchIdentity({ id: data.researchId, revision: data.revision });
  }
  document.getElementById("research-new").addEventListener("click", function() {
    if (busy) return;
    saveResearchIdentity(null);
    document.getElementById("research-form").reset();
  });
  document.getElementById("research-resume").addEventListener("click", async function() {
    if (busy || !researchIdentity) return;
    busy = true;
    updateSend();
    try {
      var response = await fetch("/api/v1/research/" + encodeURIComponent(researchIdentity.id));
      var envelope = await response.json();
      if (!response.ok) throw new Error(envelope.error && envelope.error.message || "历史记录无法载入");
      var data = envelope.data || envelope;
      var last = data.history[data.history.length - 1];
      var form = document.getElementById("research-form");
      form.elements.company.value = last.company;
      form.elements.question.value = last.question;
      form.elements.period.value = last.period;
      form.elements.operatingData.value = "";
      saveResearchIdentity({ id: researchIdentity.id, revision: data.revision });
      append({ role: "assistant", text: "已载入上次研究的判断与待验证条件。请提交完整的本期账簿。\\n\\n" + last.answer });
    } catch (error) {
      append({ role: "assistant", text: error.message });
    } finally { finishTurn(); }
  });
  saveResearchIdentity(researchIdentity);
  var STORE = "fc.chat.v1";
  var SESSION = "fc.chat.session.v1";
  var CONSENT = "fc.chat.consent.v1";
  var demoMode = /(?:^|[?&])demo=1(?:&|$)/.test(location.search);
  var messages = [];
  var sessionId = null;
  var busy = false;
  var controller = null;
  // Q 版助手：与 quant/console/build.js 同一生成器（每实例独立渐变 id）与状态机。
  var avatarSeq = 0;
  var currentMood = "idle";
  var moodTimer = null;
  function botAvatarSVG(size, state, live) {
    avatarSeq += 1;
    var id = "bav" + avatarSeq;
    var cls = "bot-avatar " + (state || "idle") + (live ? " live" : "");
    return '<span class="' + cls + '" style="width:' + size + 'px;height:' + size + 'px">' +
      '<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64" aria-hidden="true">' +
      '<defs><radialGradient id="' + id + '" cx="35%" cy="28%" r="80%">' +
      '<stop offset="0%" stop-color="#6fb1ff"/><stop offset="55%" stop-color="#3d7dff"/><stop offset="100%" stop-color="#2456e6"/>' +
      '</radialGradient></defs>' +
      '<circle cx="32" cy="32" r="29" fill="url(#' + id + ')"/>' +
      '<ellipse class="eye" cx="23.5" cy="30" rx="5.2" ry="8.6" fill="#fff"/>' +
      '<ellipse class="eye" cx="40.5" cy="30" rx="5.2" ry="8.6" fill="#fff"/>' +
      '</svg></span>';
  }
  function setBotMood(mood, holdMs) {
    if (mood !== "idle" && mood !== "think" && currentMood === "think") return; // 模型调用中不被低优先级状态打断
    currentMood = mood;
    document.querySelectorAll(".bot-avatar.live").forEach(function(a) {
      a.classList.remove("think", "happy", "alert");
      if (mood !== "idle") a.classList.add(mood);
    });
    if (moodTimer) { clearTimeout(moodTimer); moodTimer = null; }
    if (holdMs) moodTimer = setTimeout(function() { setBotMood("idle"); }, holdMs);
  }
  document.getElementById("brand-avatar").innerHTML = botAvatarSVG(20, "idle", true);
  document.getElementById("empty-avatar").innerHTML = botAvatarSVG(30, "idle", true);

  function newSessionId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return "chat-" + crypto.randomUUID();
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      return "chat-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), function(byte) {
        return byte.toString(16).padStart(2, "0");
      }).join("");
    }
    return null;
  }
  try {
    if (demoMode) {
      localStorage.removeItem(STORE);
      localStorage.removeItem(SESSION);
    }
    messages = JSON.parse(localStorage.getItem(STORE) || "[]");
    if (!Array.isArray(messages)) messages = [];
    if (demoMode) messages = [];
    sessionId = demoMode ? newSessionId() : (localStorage.getItem(SESSION) || newSessionId());
    if (sessionId && (!localStorage.getItem(SESSION) || demoMode)) localStorage.setItem(SESSION, sessionId);
  } catch (e) { messages = []; sessionId = newSessionId(); }
  if (demoMode) document.body.setAttribute("data-demo", "1");

  function persist() {
    try {
      localStorage.setItem(STORE, JSON.stringify(messages.slice(-40).map(function(m) {
        return { role: m.role, text: m.text, diag: m.diag || null, artifacts: m.artifacts || null, cites: m.cites || null, thinking: m.thinking ? String(m.thinking).slice(0, 4000) : null, trace: m.trace ? m.trace.slice(-24) : null, traceMs: m.traceMs != null ? m.traceMs : null };
      })));
      if (sessionId) localStorage.setItem(SESSION, sessionId); else localStorage.removeItem(SESSION);
    } catch (e) {}
  }
  function scroll() { thread.scrollTop = thread.scrollHeight; }
  function updateSend() {
    if (busy) { sendBtn.disabled = false; sendBtn.textContent = "■"; sendBtn.title = "停止"; return; }
    sendBtn.textContent = "↑"; sendBtn.title = "发送";
    sendBtn.disabled = !input.value.trim();
  }
  function badge(text, cls) {
    var b = document.createElement("span");
    b.className = "badge" + (cls ? " " + cls : "");
    b.textContent = text;
    return b;
  }
  function diagnostic(data, ms) {
    var parsed = (data.parsedFields || []).length;
    var missing = (data.missingInputs || []).length;
    var out = [
      ["parsed " + parsed, parsed ? "badge-good" : "badge-bad"],
      ["missing " + missing, missing ? "badge-warn" : "badge-good"]
    ];
    if (data.status === "help" || data.status === "unsupported-scope" || data.status === "invalid-input") {
      out.unshift(["status " + data.status, "badge-warn"]);
    }
    if (data.readinessStatus) out.push(["readiness " + data.readinessStatus, data.readinessStatus === "ready" ? "badge-good" : "badge-warn"]);
    if (data.decisionStatus) out.push(["decision " + data.decisionStatus, data.decisionStatus === "insufficient-evidence" ? "badge-warn" : ""]);
    if (data.draftId) out.push([data.draftId, "badge-mono"]);
    out.push([ms + " ms", ""]);
    return out;
  }
  function showAssessmentTask(diag, data) {
    var states = { "waiting-for-evidence": ["评估待补资料", "badge-warn"], completed: ["评估已完成", "badge-good"],
      failed: ["评估未完成", "badge-bad"], cancelled: ["评估已中止", "badge-warn"] };
    var state = data.assessmentTask && states[data.assessmentTask.status];
    if (state) diag.unshift(state);
    return diag;
  }
  function agentDiag(data, ms) {
    var out = [
      ["agent " + (data.steps ?? 0) + "步/" + (data.toolCalls || []).length + "工具", data.harnessStatus === "ok" ? "badge-good" : "badge-warn"],
      ["harness " + (data.harnessStatus || "n/a"), data.harnessStatus === "ok" ? "badge-good" : "badge-warn"]
    ];
    if (data.usage && data.usage.total_tokens) out.push(["tokens " + data.usage.total_tokens, ""]);
    if (data.truncated) out.push(["truncated", "badge-warn"]);
    if (data.status) out.push(["status " + data.status, data.status === "insufficient-evidence" ? "badge-warn" : ""]);
    out.push([ms + " ms", ""]);
    return showAssessmentTask(out, data);
  }
  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function inlineMarkdown(text) {
    var s = text;
    s = s.replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\\*([^*\\n]+)\\*/g, "$1<em>$2</em>");
    s = s.replace(new RegExp("\\\\x60([^\\\\x60]+)\\\\x60", "g"), "<code>$1</code>");
    s = s.replace(/\\[([^\\]]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)/g, function(_, label, url) {
      return '<a href="' + url + '" target="_blank" rel="noopener">' + label + "</a>";
    });
    return s;
  }
  function splitTableRow(line) {
    var trimmed = line.trim().replace(/^\\|/, "").replace(/\\|$/, "");
    return trimmed.split("|").map(function(cell) { return cell.trim(); });
  }
  function isTableSeparator(line) {
    return /^\\s*\\|?\\s*:?-{2,}:?\\s*(\\|\\s*:?-{2,}:?\\s*)+\\|?\\s*$/.test(line);
  }
  function renderMarkdown(src) {
    var FENCE = "\\x60\\x60\\x60";
    var lines = escapeHtml(src).split(/\\r?\\n/);
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) { i += 1; continue; }
      if (line.indexOf(FENCE) === 0) {
        var code = [];
        i += 1;
        while (i < lines.length && lines[i].indexOf(FENCE) !== 0) { code.push(lines[i]); i += 1; }
        i += 1;
        out.push("<pre><code>" + code.join("\\n") + "</code></pre>");
        continue;
      }
      var heading = /^\\s{0,3}(#{1,4})\\s+(.*)$/.exec(line);
      if (heading) {
        var level = heading[1].length;
        out.push("<h" + level + ">" + inlineMarkdown(heading[2]) + "</h" + level + ">");
        i += 1;
        continue;
      }
      if (/^\\s*---+\\s*$/.test(line)) { out.push("<hr>"); i += 1; continue; }
      if (line.indexOf("|") !== -1 && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        var header = splitTableRow(line);
        i += 2;
        var rows = [];
        while (i < lines.length && lines[i].indexOf("|") !== -1 && lines[i].trim()) {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        var thead = "<thead><tr>" + header.map(function(cell) { return "<th>" + inlineMarkdown(cell) + "</th>"; }).join("") + "</tr></thead>";
        var tbody = "<tbody>" + rows.map(function(row) {
          return "<tr>" + header.map(function(_, idx) { return "<td>" + inlineMarkdown(row[idx] || "") + "</td>"; }).join("") + "</tr>";
        }).join("") + "</tbody>";
        out.push('<div class="md-table"><table>' + thead + tbody + "</table></div>");
        continue;
      }
      var ul = /^\\s*[-*]\\s+/.test(line);
      var ol = /^\\s*\\d+\\.\\s+/.test(line);
      if (ul || ol) {
        var tag = ul ? "ul" : "ol";
        var items = [];
        while (i < lines.length && (ul ? /^\\s*[-*]\\s+/.test(lines[i]) : /^\\s*\\d+\\.\\s+/.test(lines[i]))) {
          items.push(inlineMarkdown(lines[i].replace(ul ? /^\\s*[-*]\\s+/ : /^\\s*\\d+\\.\\s+/, "")));
          i += 1;
        }
        out.push("<" + tag + ">" + items.map(function(item) { return "<li>" + item + "</li>"; }).join("") + "</" + tag + ">");
        continue;
      }
      if (/^\\s*&gt;\\s?/.test(line)) {
        var quote = [];
        while (i < lines.length && /^\\s*&gt;\\s?/.test(lines[i])) {
          quote.push(inlineMarkdown(lines[i].replace(/^\\s*&gt;\\s?/, "")));
          i += 1;
        }
        out.push("<blockquote>" + quote.join("<br>") + "</blockquote>");
        continue;
      }
      var para = [];
      while (i < lines.length && lines[i].trim() &&
        !/^\\s{0,3}#{1,4}\\s+/.test(lines[i]) &&
        !/^\\s*[-*]\\s+/.test(lines[i]) &&
        !/^\\s*\\d+\\.\\s+/.test(lines[i]) &&
        lines[i].indexOf(FENCE) !== 0 &&
        !(lines[i].indexOf("|") !== -1 && i + 1 < lines.length && isTableSeparator(lines[i + 1])) &&
        !/^\\s*&gt;\\s?/.test(lines[i]) &&
        !/^\\s*---+\\s*$/.test(lines[i])) {
        para.push(inlineMarkdown(lines[i]));
        i += 1;
      }
      out.push("<p>" + para.join("<br>") + "</p>");
    }
    return out.join("");
  }
  function artifactFromCall(call) {
    if (!call) return null;
    if (!call.ok || !call.result) {
      return { tool: call.name || "tool", title: "工具调用失败", ok: false, metrics: [{ label: "错误", value: (call.error && call.error.code) || "FAILED" }], note: (call.error && call.error.message) || "" };
    }
    var r = call.result || {};
    if (r.ok === false) {
      return {
        tool: call.name || "tool", title: "未取到数据", ok: false,
        metrics: [{ label: "Code", value: r.code || "FAILED" }],
        note: r.message || ""
      };
    }
    var title = call.name || "tool", metrics = [], note = "", verdictData = null;
    if ((call.name === "assess_draft" || call.name === "assess_prompt") && (r.assessed === false)) {
      title = "评估未通过";
      var errors = (r.validation && r.validation.errors) || [];
      metrics = [
        { label: "FieldErrors", value: errors.length },
        { label: "Missing", value: r.validation && r.validation.missingInputs ? r.validation.missingInputs.length : "n/a" }
      ];
      note = errors.slice(0, 2).map(function(e) { return (e.field || "") + ": " + (e.message || ""); }).join(" · ");
    } else if ((call.name === "assess_draft" || call.name === "assess_prompt") && (r.authoritative || r.assessmentFingerprint)) {
      title = call.name === "assess_prompt" ? "一站式评估" : "裁决结果";
      var a = r.authoritative || { TAI: r.TAI, CCI: r.CCI, riskGrade: r.riskGrade, decisionStatus: r.decisionStatus, assessmentFingerprint: r.assessmentFingerprint };
      metrics = [
        { label: "TAI", value: a.TAI },
        { label: "CCI", value: a.CCI },
        { label: "Grade", value: a.riskGrade },
        { label: "Decision", value: a.decisionStatus }
      ];
      if (a.capitalStructure) {
        metrics.push({ label: "Solvency", value: a.capitalStructure.score + (a.capitalStructure.capApplied ? " (cap " + a.capitalStructure.cciCap + ")" : "") });
      }
      note = a.assessmentFingerprint || "";
      verdictData = {
        tai: a.TAI, cci: a.CCI, grade: a.riskGrade, decision: a.decisionStatus,
        label: (r.merged && r.merged.label) || (r.draft && r.draft.label) || null,
        dimensions: r.dimensionScores || null,
        evidence: r.evidenceQuality || null,
        fingerprint: a.assessmentFingerprint || r.assessmentFingerprint || null
      };
    } else if (call.name === "what_if" && r.assessed) {
      title = "敏感性分析";
      var overrides = Object.entries(r.overrides || {}).map(function(kv) { return kv[0] + "=" + kv[1]; }).join(" ");
      metrics = [
        { label: "Override", value: overrides || "n/a" },
        { label: "CCI", value: (r.baseline ? r.baseline.CCI : "n/a") + " → " + (r.after ? r.after.CCI : "n/a") },
        { label: "Grade", value: (r.baseline ? r.baseline.riskGrade : "n/a") + " → " + (r.after ? r.after.riskGrade : "n/a") }
      ];
      note = r.delta && r.delta.CCI !== undefined ? "ΔCCI " + r.delta.CCI : ((r.delta && r.delta.note) || "");
    } else if (call.name === "validate_draft" && r.missingInputs) {
      title = "缺失清单";
      metrics = [
        { label: "Missing", value: r.missingInputs.length },
        { label: "Readiness", value: r.readinessStatus }
      ];
      note = Object.entries(r.missingByGroup || {}).map(function(kv) { return kv[0] + ":" + kv[1].length; }).join(" · ");
    } else if (call.name === "extract_from_text" && r.matchedFields) {
      title = "字段抽取";
      metrics = [{ label: "Parsed", value: r.matchedFields.length }];
      note = r.matchedFields.join(", ");
    } else if (call.name === "build_scoring_model" && r.model) {
      title = "评分模型草案";
      var wf = r.model.walkForward || {};
      metrics = [
        { label: "因子", value: (r.model.factors || []).length },
        { label: "λ 收缩", value: r.model.shrinkage ? r.model.shrinkage.lambda : "n/a" },
        { label: "样本外 IC", value: wf.compositeIc != null ? wf.compositeIc : "n/a" },
        { label: "DD 样本外", value: wf.ddIc != null ? wf.ddIc : "n/a" }
      ];
      note = "研究草案 · 未接入引擎 · 采纳需人工评审与版本升级";
    } else if (call.name === "build_research_panel" && r.panelId) {
      title = "研究面板";
      metrics = [
        { label: "公司", value: (r.resolved || []).length },
        { label: "观测", value: (r.stats || {}).observations || 0 },
        { label: "季度", value: (r.stats || {}).quarters || 0 },
        { label: "失败", value: (r.failures || []).length }
      ];
      note = r.panelId + " · point-in-time（periodEnd/申报日）· 研究用，不改权威评分";
    } else if (call.name === "factor_report" && r.factors) {
      title = "因子报告";
      metrics = [
        { label: "因子", value: (r.factors || []).length },
        { label: "观测", value: r.observations || 0 },
        { label: "标签", value: r.labelStatus }
      ];
      note = r.labelStatus === "available" ? "显式标签 · IC 探索性 · 校正结果见 multipleTesting 块"
        : r.labelStatus === "proxy-market" ? "代理标签（前瞻 90d 收益，filed 对齐）· DD 为结构基准 · IC 探索性"
        : "标签未接入：只报覆盖率与描述统计，不报 IC";
    } else if (call.name === "assess_public_company" && r.company) {
      title = "公开数据 · 资本结构";
      metrics = [
        { label: "公司", value: r.company.name + " (" + r.company.ticker + ")" },
        { label: "Solvency", value: r.capitalStructure ? r.capitalStructure.score : "n/a" },
        { label: "CCI 上限", value: r.capitalStructure ? r.capitalStructure.cciCap : "n/a" },
        { label: "缺口", value: (r.missingInputs || []).length }
      ];
      note = r.capitalStructure
        ? "净债务/年化收入 " + r.capitalStructure.netDebtToRevenueX + "x · 现金/债务 " + r.capitalStructure.cashToDebtPct + "% · CCI 需经营数据"
        : (r.derived ? r.derived.basis : "");
    } else if (call.name === "lookup_public_company" && r.company) {
      title = "公开数据";
      var firstPeriod = (r.facts && r.facts[0]) ? r.facts[0].periodEnd : null;
      var compact = (r.facts || []).filter(function(f) { return f.periodEnd === firstPeriod; })
        .map(function(f) { return f.label + " " + Math.round(f.value / 1e6) + "M"; }).join(" · ");
      metrics = [
        { label: "公司", value: r.company.name + " (" + r.company.ticker + ")" },
        { label: "指标", value: (r.facts || []).length },
        { label: "缺口", value: (r.missing || []).length }
      ];
      note = compact + (r.facts && r.facts[0] ? " · " + r.facts[0].form + " " + firstPeriod : "");
    } else if (call.name === "import_csv" && r.imported) {
      title = "CSV 导入";
      metrics = [
        { label: "Rows", value: r.draft && r.draft.monthlySeries ? r.draft.monthlySeries.length : "n/a" },
        { label: "Basis", value: r.evidenceStatus ? r.evidenceStatus.basis : "n/a" }
      ];
      note = r.digest || "";
    } else if (call.name === "calibration_report" && r.buckets) {
      title = "校准表";
      var pct = function(v) { return v == null ? "n/a" : (v * 100).toFixed(1) + "%"; };
      var ci = r.baseRateCi95 ? pct(r.baseRateCi95.lower) + "–" + pct(r.baseRateCi95.upper) : "n/a";
      var brier = r.brier || {};
      var wf = r.walkForward || {};
      var sens = r.labelSensitivity || {};
      metrics = [
        { label: "标注观测", value: (r.coverage || {}).labeled ?? "n/a" },
        { label: "基准事件率", value: pct(r.baseRate) + " · CI " + ci },
        { label: "Brier", value: (brier.inSample ?? "n/a") + " · LOO " + (brier.leaveOneOut ? brier.leaveOneOut.score : "n/a") },
        { label: "Walk-forward", value: wf.status || "n/a" },
        { label: "标签正例", value: sens.strict && sens.distress ? sens.strict.positives + " 严格 / " + sens.distress.positives + " 广义" : "n/a" },
        { label: "单调性", value: r.monotonicity && r.monotonicity.ok ? "ok" : "违反" }
      ];
      note = "分桶事件率是样本统计，非拟合违约概率 · Wilson 95% CI · walk-forward 正例不足时不算证据 · 严格/广义标签不可混用";
    } else if (call.name === "fetch_public_commitments" && r.company) {
      title = "算力承诺 · 文本抽取";
      var cm = r.commitments || {};
      var fmtB = function(v) { return v == null ? "n/a" : Math.round(v / 1e9 * 10) / 10 + "B"; };
      metrics = [
        { label: "公司", value: r.company.name + " (" + r.company.ticker + ")" },
        { label: "总承诺", value: fmtB(cm.aggregateCommittedSpendUsd) },
        { label: "12个月内", value: fmtB(cm.twelveMonthCommittedSpendUsd) },
        { label: "流动性", value: fmtB(cm.liquidityUsd) }
      ];
      if (r.marketData) metrics.push({ label: "市值", value: fmtB(r.marketData.marketCapUsd) + " (" + r.marketData.priceDate + ")" });
      note = (cm.commitmentCoverageConservativeX != null ? "保守覆盖 " + cm.commitmentCoverageConservativeX + "x · " : "抽取不完整 · ")
        + (r.marketData ? "股本来源 " + r.marketData.sharesSource + " · " : "")
        + (r.filing ? r.filing.form + " " + r.filing.filed + " · " : "")
        + "文本摘录（documented 级）· 需人工核对原文片段";
    } else if (call.name === "check_predictions" && r.summary) {
      title = "预测裁判";
      metrics = [
        { label: "预测", value: r.summary.total },
        { label: "PASS", value: r.summary.pass },
        { label: "FAIL", value: r.summary.fail },
        { label: "PENDING", value: r.summary.pending },
        { label: "不可验证", value: r.summary.unverifiable }
      ];
      note = "账本冻结 · 证据带 periodEnd/filed + 指纹 · FAIL 永久记录";
    } else if (call.name === "replay_report" && r.rule) {
      title = "评估回放";
      metrics = [
        { label: "标注观测", value: (r.coverage || {}).labeled ?? "n/a" },
        { label: "命中", value: (r.rates || {}).recall ?? "n/a" },
        { label: "误报率", value: (r.rates || {}).falsePositiveRate ?? "n/a" },
        { label: "精确率", value: (r.rates || {}).precision ?? "n/a" }
      ];
      note = "代理标签（前瞻 90d 跌幅 ≤ −40%）· 非信用事件 · 回放统计，非预测有效性证明";
    } else if (call.name === "attach_evidence" && r.attached) {
      title = "证据接入";
      var es = r.evidenceStatus || {};
      metrics = [
        { label: "附加字段", value: (r.attachedFields || []).length },
        { label: "不一致", value: (r.mismatched || []).length },
        { label: "Basis", value: es.basis || "n/a" },
        { label: "Documented", value: es.counts ? es.counts.documented : "n/a" }
      ];
      note = String(r.digest || "").slice(0, 23) + "… · documented 级（上传文件）· 非独立验证"
        + ((r.mismatched || []).length ? " · 不一致字段未采信" : "");
    } else if (call.name === "query_compute_knowledge" && (r.concept || r.concepts || r.chains || r.seam || r.overview)) {
      title = "知识图谱";
      var kg = r.concept
        ? [{ label: "概念", value: r.concept.label }, { label: "类型", value: r.concept.type }, { label: "关联边", value: (r.concept.related ? (r.concept.related.out.length + r.concept.related.in.length) : 0) }]
        : r.concepts ? [{ label: "候选", value: r.concepts.length }]
        : r.chains ? [{ label: "链", value: r.chains.map(function(c) { return c.name; }).join(",") }]
        : r.seam ? [{ label: "接缝", value: r.seam.seam }, { label: "风险", value: r.seam.risks.length }]
        : [{ label: "节点", value: (r.overview ? r.overview.stats.nodes : "n/a") }, { label: "链", value: (r.overview ? r.overview.chains.length : "n/a") }];
      metrics = kg;
      note = "领域底图 · 事实带出处 · 非评估输入";
    } else if (call.name === "query_governance_events" && r.events) {
      title = "治理事件";
      var latestGovernance = (r.events || [])[r.events.length - 1] || null;
      metrics = [
        { label: "公司", value: r.query || "n/a" },
        { label: "事件", value: (r.events || []).length },
        { label: "最近", value: latestGovernance ? latestGovernance.eventDate + " · " + latestGovernance.eventType : "n/a" }
      ];
      note = "8-K Item 5.02 · 治理/关键人 overlay · 非信用事件标签 · 非股价预测";
    } else if (call.name === "preset_draft" && r.draft) {
      title = "示例草稿";
      metrics = [{ label: "Key", value: r.key }];
      note = r.note || "";
    } else {
      metrics = [{ label: "Status", value: "ok" }];
    }
    var artifact = { tool: call.name || "tool", title: title, ok: true, metrics: metrics, note: note };
    if (verdictData) artifact.verdict = verdictData;
    return artifact;
  }
  function verdictDecisionLabel(status) {
    var map = {
      "insufficient-evidence": "证据不足",
      "enhanced-review": "加强复核",
      "standard-review": "标准复核",
      "eligible-for-review": "可进入人工评审",
      "reject-confirmed-integrity": "拒绝 · 完整性问题",
      "simulation-only": "仅模拟"
    };
    return map[status] || status || "n/a";
  }
  function verdictDecisionTone(status) {
    if (status === "insufficient-evidence") return "warn";
    if (status === "reject-confirmed-integrity") return "bad";
    if (status === "eligible-for-review" || status === "standard-review") return "good";
    return "";
  }
  function verdictStrengthLabel(strength) {
    if (strength === "low") return "低";
    if (strength === "medium") return "中";
    if (strength === "high") return "高";
    return strength || "n/a";
  }
  function verdictCap(evidence) {
    var caps = evidence && evidence.caps;
    if (!Array.isArray(caps)) return null;
    for (var i = 0; i < caps.length; i++) {
      var tail = String(caps[i]).split(":").pop().trim();
      var value = Number(tail);
      if (isFinite(value)) return value;
    }
    return null;
  }
  function renderVerdictCard(a) {
    var v = a.verdict || {};
    var card = document.createElement("div");
    card.className = "artifact verdict-card";
    card.setAttribute("data-tool", a.tool || "assess_prompt");

    var head = document.createElement("div");
    head.className = "verdict-head";
    var title = document.createElement("span");
    title.className = "verdict-title";
    var titleText = a.title || "裁决结果";
    if (v.label) titleText += " · " + v.label;
    title.textContent = titleText;
    var tool = document.createElement("span");
    tool.className = "artifact-tool";
    tool.textContent = a.tool || "assess_prompt";
    head.appendChild(title);
    head.appendChild(tool);
    card.appendChild(head);

    var hero = document.createElement("div");
    hero.className = "verdict-hero";

    var cciBlock = document.createElement("div");
    cciBlock.className = "verdict-stat";
    var cciLabel = document.createElement("span");
    cciLabel.className = "verdict-stat-label";
    cciLabel.textContent = "CCI";
    var cciValue = document.createElement("b");
    cciValue.className = "verdict-cci";
    cciValue.textContent = v.cci == null ? "n/a" : String(v.cci);
    cciBlock.appendChild(cciLabel);
    cciBlock.appendChild(cciValue);
    hero.appendChild(cciBlock);

    var gradeBlock = document.createElement("div");
    gradeBlock.className = "verdict-stat";
    var gradeLabel = document.createElement("span");
    gradeLabel.className = "verdict-stat-label";
    gradeLabel.textContent = "GRADE";
    var grade = document.createElement("span");
    var gradeKey = String(v.grade || "").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
    grade.className = "verdict-grade" + (gradeKey ? " grade-" + gradeKey : "");
    grade.textContent = v.grade || "n/a";
    gradeBlock.appendChild(gradeLabel);
    gradeBlock.appendChild(grade);
    hero.appendChild(gradeBlock);

    var taiBlock = document.createElement("div");
    taiBlock.className = "verdict-stat";
    var taiLabel = document.createElement("span");
    taiLabel.className = "verdict-stat-label";
    taiLabel.textContent = "TAI";
    var taiValue = document.createElement("b");
    taiValue.className = "verdict-tai";
    taiValue.textContent = v.tai == null ? "n/a" : String(v.tai);
    taiBlock.appendChild(taiLabel);
    taiBlock.appendChild(taiValue);
    hero.appendChild(taiBlock);

    card.appendChild(hero);

    var dims = v.dimensions || {};
    var order = [
      ["tokenActivity", "Token 活动"],
      ["repayment", "回款"],
      ["customer", "客户"],
      ["economics", "经济性"],
      ["continuity", "连续性"]
    ];
    var dimsBox = document.createElement("div");
    dimsBox.className = "verdict-dims";
    order.forEach(function(pair) {
      var value = dims[pair[0]];
      if (value == null || !isFinite(value)) return;
      var row = document.createElement("div");
      row.className = "dim-row";
      var name = document.createElement("span");
      name.className = "dim-name";
      name.textContent = pair[1];
      var track = document.createElement("div");
      track.className = "dim-track";
      var fill = document.createElement("div");
      fill.className = "dim-fill" + (value >= 85 ? " good" : value >= 70 ? " warn" : " bad");
      fill.style.width = Math.max(0, Math.min(100, value)) + "%";
      track.appendChild(fill);
      var score = document.createElement("span");
      score.className = "dim-score";
      score.textContent = String(value);
      row.appendChild(name);
      row.appendChild(track);
      row.appendChild(score);
      dimsBox.appendChild(row);
    });
    if (dimsBox.children.length) card.appendChild(dimsBox);

    var ev = v.evidence || {};
    var evBox = document.createElement("div");
    evBox.className = "verdict-evidence";
    var evLabel = document.createElement("span");
    evLabel.textContent = "证据质量";
    var evScore = document.createElement("b");
    evScore.textContent = (ev.score == null ? "n/a" : String(ev.score)) + "/100";
    var evMeta = document.createElement("span");
    var cap = verdictCap(ev);
    evMeta.textContent = "· " + verdictStrengthLabel(ev.strength) + (cap == null ? "" : " · 上限 " + cap);
    var decision = document.createElement("span");
    decision.className = "verdict-decision " + verdictDecisionTone(v.decision);
    decision.textContent = verdictDecisionLabel(v.decision);
    evBox.appendChild(evLabel);
    evBox.appendChild(evScore);
    evBox.appendChild(evMeta);
    evBox.appendChild(decision);
    card.appendChild(evBox);

    var note = document.createElement("div");
    note.className = "verdict-note";
    note.textContent = "经营评分与证据质量分开呈现：decision 由证据强度决定，不由分数决定。";
    card.appendChild(note);

    if (v.fingerprint) {
      var fp = document.createElement("details");
      fp.className = "verdict-fp";
      var fpSummary = document.createElement("summary");
      fpSummary.textContent = "指纹 " + String(v.fingerprint).slice(0, 12);
      var fpCode = document.createElement("code");
      fpCode.textContent = String(v.fingerprint);
      fp.appendChild(fpSummary);
      fp.appendChild(fpCode);
      card.appendChild(fp);
    }

    return card;
  }
  function renderArtifacts(artifacts) {
    var box = document.createElement("div");
    box.className = "artifacts";
    (artifacts || []).forEach(function(a) {
      if (a.verdict) {
        box.appendChild(renderVerdictCard(a));
        return;
      }
      var card = document.createElement("div");
      card.className = "artifact";
      card.setAttribute("data-tool", a.tool || "tool");
      var head = document.createElement("div");
      head.className = "artifact-head";
      var dot = document.createElement("span");
      dot.className = "artifact-dot" + (a.ok ? "" : " bad");
      head.appendChild(dot);
      var t = document.createElement("span");
      t.className = "artifact-title";
      t.textContent = a.title;
      head.appendChild(t);
      var tool = document.createElement("span");
      tool.className = "artifact-tool";
      tool.textContent = a.tool;
      head.appendChild(tool);
      card.appendChild(head);
      var grid = document.createElement("div");
      grid.className = "artifact-grid";
      (a.metrics || []).forEach(function(m) {
        var kv = document.createElement("div");
        kv.className = "artifact-kv";
        kv.textContent = m.label + " ";
        var b = document.createElement("b");
        b.textContent = String(m.value == null ? "n/a" : m.value);
        kv.appendChild(b);
        grid.appendChild(kv);
      });
      card.appendChild(grid);
      if (a.note) {
        var note = document.createElement("div");
        note.className = "artifact-note";
        note.textContent = a.note;
        card.appendChild(note);
      }
      box.appendChild(card);
    });
    return box;
  }
  function formatTraceDuration(ms) {
    if (typeof ms !== "number" || !isFinite(ms) || ms < 0) return "";
    if (ms < 100) return "<0.1s";
    return (ms / 1000).toFixed(1) + "s";
  }
  function traceStepIcon(step) {
    if (step.status === "failed") return "✗";
    if (step.kind === "tool" || step.kind === "answer") return "✓";
    if (step.kind === "reasoning") return "…";
    return "›";
  }
  function renderTraceBody(steps) {
    var box = document.createElement("div");
    box.className = "trace-body";
    (steps || []).forEach(function(step) {
      var row = document.createElement("div");
      row.className = "trace-step " + (step.kind || "") + " " + (step.status || "");
      var rail = document.createElement("div");
      rail.className = "trace-rail";
      var icon = document.createElement("span");
      icon.className = "trace-icon";
      if (step.status === "running") {
        var spinner = document.createElement("span");
        spinner.className = "trace-spinner";
        icon.appendChild(spinner);
      } else {
        icon.textContent = traceStepIcon(step);
      }
      rail.appendChild(icon);
      var main = document.createElement("div");
      main.className = "trace-main";
      var label = document.createElement("div");
      label.className = "trace-label";
      var name = document.createElement("span");
      name.textContent = step.label || step.kind || "step";
      label.appendChild(name);
      if (step.kindTag) {
        var kind = document.createElement("span");
        kind.className = "trace-kind";
        kind.textContent = step.kindTag;
        label.appendChild(kind);
      }
      if (step.durationMs != null && isFinite(step.durationMs)) {
        var time = document.createElement("span");
        time.className = "trace-time";
        time.textContent = formatTraceDuration(step.durationMs);
        label.appendChild(time);
      }
      main.appendChild(label);
      if (step.detail) {
        var detail = document.createElement("div");
        detail.className = "trace-detail";
        detail.textContent = String(step.detail).slice(0, 800);
        main.appendChild(detail);
      }
      row.appendChild(rail);
      row.appendChild(main);
      box.appendChild(row);
    });
    return box;
  }
  function renderMessage(m) {
    var div = document.createElement("div");
    div.className = "msg " + (m.role === "user" ? "user" : "assistant");
    if (m.trace && m.trace.length) {
      var think = document.createElement("details");
      think.className = "think";
      var thinkSummary = document.createElement("summary");
      var traceMs = m.traceMs != null ? m.traceMs : 0;
      thinkSummary.textContent = "思考链 · " + m.trace.length + " 步" + (traceMs ? " · " + formatTraceDuration(traceMs) : "") + "（模型注记非权威）";
      think.appendChild(thinkSummary);
      think.appendChild(renderTraceBody(m.trace));
      div.appendChild(think);
    } else if (m.thinking) {
      var think = document.createElement("details");
      think.className = "think";
      var thinkSummary = document.createElement("summary");
      thinkSummary.textContent = "思考链 · 推理与研究底稿（模型注记非权威）";
      var thinkBody = document.createElement("div");
      thinkBody.className = "think-body";
      String(m.thinking).split("\\n").forEach(function(line) {
        if (!line) return;
        var row = document.createElement("div");
        if (line.indexOf("研究底稿｜") === 0) {
          row.className = "think-line research";
          var tag = document.createElement("span");
          tag.className = "think-tag";
          tag.textContent = "研究底稿";
          row.appendChild(tag);
          var note = document.createElement("span");
          note.textContent = line.replace(/^研究底稿｜/, "");
          row.appendChild(note);
        } else {
          row.className = "think-line model";
          row.textContent = line;
        }
        thinkBody.appendChild(row);
      });
      think.appendChild(thinkSummary);
      think.appendChild(thinkBody);
      div.appendChild(think);
    }
    if (m.role === "assistant") {
      var textDiv = document.createElement("div");
      textDiv.className = "md";
      textDiv.innerHTML = renderMarkdown(m.text);
      div.appendChild(textDiv);
    } else {
      var textSpan = document.createElement("span");
      textSpan.textContent = m.text;
      div.appendChild(textSpan);
    }
    if (m.artifacts && m.artifacts.length) div.appendChild(renderArtifacts(m.artifacts));
    if (m.cites && m.cites.length) {
      var cites = document.createElement("div");
      cites.className = "cites";
      m.cites.forEach(function(c) {
        cites.appendChild(badge((c.tool || "tool") + " · " + String(c.assessmentFingerprint || c.evalRunId || "").slice(0, 14), "badge-mono"));
      });
      div.appendChild(cites);
    }
    if (m.diag && m.diag.length) {
      var diag = document.createElement("div");
      diag.className = "diag";
      m.diag.forEach(function(item) { diag.appendChild(badge(item[0], item[1])); });
      div.appendChild(diag);
    }
    if (m.raw) {
      var details = document.createElement("details");
      details.className = "raw";
      var summary = document.createElement("summary");
      var parsed = (m.raw.data && m.raw.data.parsedFields) || (m.raw.toolCalls || []).map(function(c) { return c.name; });
      summary.textContent = "诊断：parsedFields = " + (parsed.length ? parsed.join(", ") : "—") + " · 原始响应";
      details.appendChild(summary);
      var pre = document.createElement("pre");
      pre.textContent = JSON.stringify(m.raw, null, 1);
      details.appendChild(pre);
      div.appendChild(details);
    }
    if (m.role === "user") {
      thread.appendChild(div);
    } else {
      var row = document.createElement("div");
      row.className = "msg-row";
      row.innerHTML = botAvatarSVG(26, "idle");
      row.appendChild(div);
      thread.appendChild(row);
    }
    thread.style.display = "flex";
    empty.style.display = "none";
    document.body.classList.add("has-messages");
    scroll();
  }
  function append(m) {
    messages.push(m);
    persist();
    renderMessage(m);
  }
  function stopStream() {
    if (!controller) return;
    try { controller.abort(); } catch (e) {}
  }
  function finishTurn() {
    busy = false;
    controller = null;
    updateSend();
  }
  function renderFollowups() {
    Array.prototype.slice.call(thread.querySelectorAll(".followups")).forEach(function(node) {
      if (node.parentNode) node.parentNode.removeChild(node);
    });
    var row = document.createElement("div");
    row.className = "followups";
    [
      "回款率从 96% 降到 90%，CCI 会怎么变？",
      "还缺什么证据？"
    ].forEach(function(text) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "followup";
      btn.textContent = text;
      btn.addEventListener("click", function() { sendPrompt(text); });
      row.appendChild(btn);
    });
    thread.appendChild(row);
    scroll();
  }
  function renderAgentResult(result, started, traceSteps, traceMs) {
    var answer = result && typeof result.answer === "string" ? result.answer : "";
    if (!answer && result && result.code) answer = "ERROR " + result.code + (result.note ? "：" + result.note : "");
    if (!answer) answer = "（无 answer 字段）";
    var diag = agentDiag(result || {}, Date.now() - started);
    var artifacts = ((result && result.toolCalls) || []).map(function(call) { return artifactFromCall(call); }).filter(Boolean);
    var cites = (result && result.citations) || [];
    if (result && result.sessionId) sessionId = result.sessionId;
    append({ role: "assistant", text: answer, diag: diag, artifacts: artifacts, cites: cites, raw: result || null, thinking: (result && result.reasoning) || null, trace: traceSteps || null, traceMs: traceMs != null ? traceMs : null });
    if (artifacts.some(function(a) { return a.verdict; })) renderFollowups();
  }
  function streamAgentTurn(prompt, started) {
    var payload = { prompt: prompt, modelConsent: true };
    if (sessionId) payload.sessionId = sessionId;
    var live = document.createElement("div");
    live.className = "msg assistant";
    var meta = document.createElement("div");
    meta.className = "live-meta";
    meta.textContent = "正在连接模型…";
    var traceSteps = [];
    var traceStarted = started || Date.now();
    var traceTimer = null;
    var traceAnswerStep = null;
    var think = document.createElement("details");
    think.className = "think";
    think.open = true;
    var thinkSummary = document.createElement("summary");
    thinkSummary.textContent = "思考链 · 执行中 · 0.0s";
    var traceHost = document.createElement("div");
    think.appendChild(thinkSummary);
    think.appendChild(traceHost);
    function traceRender() {
      while (traceHost.firstChild) traceHost.removeChild(traceHost.firstChild);
      traceHost.appendChild(renderTraceBody(traceSteps));
    }
    function traceHead() {
      thinkSummary.textContent = "思考链 · 执行中 · " + formatTraceDuration(Date.now() - traceStarted);
    }
    function tracePush(step) {
      traceSteps.push(step);
      traceRender();
    }
    function stopTrace() {
      if (traceTimer) { clearInterval(traceTimer); traceTimer = null; }
      traceSteps.forEach(function(step) { if (step.status === "running") step.status = "failed"; });
      thinkSummary.textContent = "思考链 · " + traceSteps.length + " 步 · " + formatTraceDuration(Date.now() - traceStarted);
    }
    traceRender();
    traceTimer = setInterval(traceHead, 250);
    var body = document.createElement("div");
    body.className = "live-body";
    var text = document.createElement("span");
    text.className = "live-text md";
    var rawText = "";
    var caret = document.createElement("span");
    caret.className = "caret";
    body.appendChild(text);
    body.appendChild(caret);
    live.appendChild(meta);
    live.appendChild(think);
    live.appendChild(body);
    var row = document.createElement("div");
    row.className = "msg-row";
    row.innerHTML = botAvatarSVG(26, "idle", true);
    row.appendChild(live);
    thread.appendChild(row);
    thread.style.display = "flex";
    empty.style.display = "none";
    document.body.classList.add("has-messages");
    scroll();
    setBotMood("think");
    var finalResult = null;
    controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    function handleEvent(event) {
      if (!event || !event.type) return;
      if (event.type === "thinking") {
        if (typeof event.text === "string" && event.text) {
          if (event.text.indexOf("[route]") === 0) {
            tracePush({ kind: "route", label: "路由", detail: event.text.replace(/^\\[route\\]\\s*/, ""), status: "done" });
          } else if (event.source === "research") {
            tracePush({ kind: "research", label: "研究底稿", detail: event.text.replace(/^研究底稿｜/, ""), status: "done" });
          } else {
            var last = traceSteps[traceSteps.length - 1];
            if (!last || last.kind !== "reasoning" || last.status !== "running") {
              last = { kind: "reasoning", label: "推理", detail: "", status: "running" };
              traceSteps.push(last);
            }
            last.detail = String(last.detail + event.text).slice(0, 1600);
            traceRender();
          }
          think.open = true;
          meta.textContent = "思考中…";
          scroll();
        }
      } else if (event.type === "delta") {
        if (typeof event.text === "string" && event.text) {
          traceSteps.forEach(function(step) { if (step.kind === "reasoning" && step.status === "running") step.status = "done"; });
          if (!traceAnswerStep) {
            traceAnswerStep = { kind: "answer", label: "回答", status: "running", detail: "生成中…", startedAt: Date.now() };
            traceSteps.push(traceAnswerStep);
          } else {
            traceAnswerStep.status = "running";
            traceAnswerStep.detail = "生成中…";
          }
          rawText += event.text;
          text.innerHTML = renderMarkdown(rawText);
          meta.textContent = "正在生成…";
          traceRender();
          scroll();
        }
      } else if (event.type === "reset") {
        rawText = "";
        text.innerHTML = "";
        meta.textContent = "工具结果已返回，正在组织回答…";
        if (traceAnswerStep) { traceAnswerStep.detail = "重新组织回答…"; traceRender(); }
      } else if (event.type === "toolStart") {
        tracePush({ kind: "tool", label: event.name || "tool", kindTag: "tool", status: "running", detail: "参数 " + String(event.argsPreview || "").slice(0, 120), startedAt: Date.now(), step: event.step });
        meta.textContent = "执行 " + (event.name || "工具") + "…";
        scroll();
      } else if (event.type === "tool") {
        var calls = event.calls || [];
        calls.forEach(function(call) {
          var pending = null;
          for (var i = traceSteps.length - 1; i >= 0; i -= 1) {
            if (traceSteps[i].kind === "tool" && traceSteps[i].status === "running" && traceSteps[i].step === event.step && traceSteps[i].label === (call.name || "tool")) { pending = traceSteps[i]; break; }
          }
          if (!pending) {
            for (var j = traceSteps.length - 1; j >= 0; j -= 1) {
              if (traceSteps[j].kind === "tool" && traceSteps[j].status === "running") { pending = traceSteps[j]; break; }
            }
          }
          if (pending) {
            pending.status = call.ok === false ? "failed" : "done";
            pending.endedAt = Date.now();
            pending.durationMs = pending.startedAt ? pending.endedAt - pending.startedAt : null;
            var summary = artifactFromCall({ name: call.name, ok: call.ok, result: call.result, error: call.error });
            if (summary && summary.metrics && summary.metrics.length) {
              pending.detail = summary.metrics.slice(0, 4).map(function(m) { return m.label + " " + m.value; }).join(" · ");
            } else {
              pending.detail = call.ok === false ? "失败" : "完成";
            }
          }
        });
        var names = calls.map(function(call) { return (call.name || "tool") + (call.ok === false ? " ✗" : " ✓"); }).join(" · ");
        meta.textContent = "步骤 " + (event.step || "?") + " · " + (names || "工具");
        traceRender();
        scroll();
      } else if (event.type === "done") {
        finalResult = event.result || null;
        traceSteps.forEach(function(step) { if (step.status === "running") step.status = "done"; });
        if (traceAnswerStep) { traceAnswerStep.detail = "生成完成"; traceAnswerStep.durationMs = Date.now() - (traceAnswerStep.startedAt || traceStarted); }
        stopTrace();
        traceRender();
      }
    }
    fetch("/api/v1/agent/ask/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "text/event-stream" },
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    }).then(function(response) {
      if (!response.ok) {
        return response.text().then(function(raw) {
          var body = null;
          try { body = JSON.parse(raw); } catch (e) {}
          var code = (body && (body.code || body.errorCode)) || ("HTTP " + response.status);
          var message = body && (body.error || body.message);
          if (message && typeof message !== "string") message = message.message || JSON.stringify(message);
          throw new Error(code + ": " + (message || raw.slice(0, 200)));
        });
      }
      if (!response.body || typeof response.body.getReader !== "function") {
        return response.json().then(function(envelope) {
          var data = envelope && envelope.data ? envelope.data : envelope;
          if (!data || data.answer === undefined) throw new Error("流式响应不可读（浏览器不支持 ReadableStream）");
          finalResult = data;
        });
      }
      var reader = response.body.getReader();
      var decoder = new TextDecoder();
      var buffer = "";
      function drain() {
        var frames = buffer.split("\\n\\n");
        buffer = frames.pop();
        frames.forEach(function(frame) {
          var data = "";
          frame.split("\\n").forEach(function(line) {
            if (line.indexOf("data:") === 0) data += line.slice(5).trim();
          });
          if (!data) return;
          try { handleEvent(JSON.parse(data)); } catch (e) {}
        });
      }
      function pump() {
        return reader.read().then(function(chunk) {
          if (chunk.done) {
            if (buffer.trim()) { buffer += "\\n\\n"; drain(); }
            return;
          }
          buffer += decoder.decode(chunk.value, { stream: true });
          drain();
          return pump();
        });
      }
      return pump();
    }).then(function() {
      if (!finalResult) throw new Error("流式响应未返回 done 事件");
      stopTrace();
      if (row.parentNode) row.parentNode.removeChild(row);
      setBotMood("idle"); // 先释放 think（think 有优先级保护，直接切 happy 会被挡）
      setBotMood(finalResult && finalResult.harnessStatus === "ok" ? "happy" : "idle", 1600);
      renderAgentResult(finalResult, started, traceSteps, Date.now() - traceStarted);
    }).catch(function(error) {
      stopTrace();
      if (row.parentNode) row.parentNode.removeChild(row);
      setBotMood("idle");
      setBotMood("alert", 1600);
      if (error && error.name === "AbortError") {
        var partial = rawText;
        append({ role: "assistant", text: (partial ? partial + "\\n\\n" : "") + "（已停止）", diag: [["stopped", "badge-warn"]], trace: traceSteps, traceMs: Date.now() - traceStarted });
        return;
      }
      append({ role: "assistant", text: "请求失败：" + (error && error.message ? error.message : String(error)), trace: traceSteps, traceMs: Date.now() - traceStarted });
    }).finally(function() {
      if (traceTimer) { clearInterval(traceTimer); traceTimer = null; }
      finishTurn();
    });
  }
  function sendPrompt(text) {
    if (busy) return;
    input.value = text;
    updateSend();
    send();
  }
  document.getElementById("research-form").addEventListener("submit", async function(event) {
    event.preventDefault();
    if (busy) return;
    var form = event.currentTarget;
    var payload = Object.fromEntries(new FormData(form));
    for (var key of Object.keys(payload)) payload[key] = payload[key].trim();
    payload.modelConsent = payload.modelConsent === "on";
    if (!payload.company || !payload.period || !payload.question) return;
    try {
      if (payload.operatingData) payload.operatingData = JSON.parse(payload.operatingData);
      else delete payload.operatingData;
    } catch {
      append({ role: "assistant", text: "经营账簿 JSON 格式有误，请更正后重试。" });
      return;
    }
    if (!researchIdentity) {
      if (typeof crypto.randomUUID !== "function") {
        append({ role: "assistant", text: "当前浏览器无法创建研究标识，请使用支持安全随机标识的浏览器。" });
        return;
      }
      saveResearchIdentity({ id: crypto.randomUUID(), revision: 0 });
    }
    payload.researchId = researchIdentity.id;
    payload.expectedRevision = researchIdentity.revision;
    busy = true;
    updateSend();
    append({ role: "user", text: payload.company + " · " + payload.period + "\\n\\n" + payload.question });
    try {
      var response = await fetch("/api/v1/research", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
      });
      var body = await response.json();
      var data = body.data || body;
      if (!response.ok) {
        var details = body.error && Array.isArray(body.error.details) ? body.error.details : [];
        var detailText = details.map(function(detail) { return detail.path + " " + detail.message; }).join(" · ");
        throw new Error(detailText || (body.error && body.error.message) || "HTTP " + response.status);
      }
      if (!data.answer) throw new Error("本次研究未返回交付物");
      researchResult(data);
      var sources = Array.from(new Set((data.evidence || []).map(function(fact) { return fact.sourceUrl; })
        .filter(function(url) { return typeof url === "string" && url.startsWith("https://data.sec.gov/"); })));
      var citations = sources.map(function(url, index) { return "[SEC 申报数据 " + (index + 1) + "](" + url + ")"; });
      append({ role: "assistant", text: data.answer + (citations.length ? "\\n\\n资料来源：" + citations.join(" · ") : "") });
    } catch (error) {
      append({ role: "assistant", text: "研究未完成：" + error.message });
    } finally {
      finishTurn();
    }
  });
  function send() {
    var prompt = input.value.trim();
    if (!prompt || busy) return;
    Array.prototype.slice.call(thread.querySelectorAll(".followups")).forEach(function(node) {
      if (node.parentNode) node.parentNode.removeChild(node);
    });
    append({ role: "user", text: prompt });
    input.value = "";
    busy = true;
    updateSend();
    var started = Date.now();
    var agentMode = consent.checked;
    if (agentMode) { streamAgentTurn(prompt, started); return; }
    var payload = { prompt: prompt };
    if (sessionId) payload.sessionId = sessionId;
    fetch("/api/finch/assess", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function(response) {
      return response.text().then(function(text) { return { status: response.status, text: text }; });
    }).then(function(result) {
      var body = null;
      try { body = JSON.parse(result.text); } catch (e) {}
      var data = body && body.data ? body.data : null;
      var answer, diag;
      if (body && (body.code || body.error) && result.status !== 200) {
        var code = body.code || (body.error && body.error.code) || "UNKNOWN";
        var message = body.error && typeof body.error === "string" ? body.error : (body.error && body.error.message) || (body.error || "");
        answer = "ERROR " + code + ": " + message;
      } else {
        data = data || (body && body.data === undefined ? body : null);
        answer = data && (data.answer || data.message)
          ? (data.answer || data.message)
          : (body && body.error ? "ERROR " + (body.error.code || "UNKNOWN") + ": " + (body.error.message || "") : "（无 answer 字段，HTTP " + result.status + "）");
        diag = data ? showAssessmentTask(diagnostic(data, Date.now() - started), data) : [["HTTP " + result.status, "badge-bad"]];
        if (data && data.sessionId) sessionId = data.sessionId;
      }
      append({ role: "assistant", text: answer, diag: diag });
    }).catch(function(error) {
      append({ role: "assistant", text: "请求失败：" + (error && error.message ? error.message : String(error)) });
    }).finally(finishTurn);
  }

  if (messages.length) {
    var restored = messages.slice();
    messages = [];
    restored.forEach(function(m) { messages.push(m); renderMessage(m); });
    persist();
  }

  chips.addEventListener("click", function(event) {
    var button = event.target.closest("button[data-company]");
    if (!button) return;
    var form = document.getElementById("research-form");
    form.elements.company.value = button.dataset.company;
    form.elements.question.value = button.dataset.question;
    form.elements.period.focus();
  });
  input.addEventListener("input", updateSend);
  input.addEventListener("keydown", function(event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  });
  function updateModeLabel() {
    var label = consent.checked ? "Agent 编排 · 引擎裁决" : "确定性模式 · 无模型调用";
    consentLabel.textContent = label;
    modeLabel.textContent = label;
  }
  try {
    var savedConsent = localStorage.getItem(CONSENT);
    consent.checked = demoMode || savedConsent === "1";
  } catch (e) { consent.checked = demoMode; }
  updateModeLabel();
  consent.addEventListener("change", function() {
    updateModeLabel();
    try { localStorage.setItem(CONSENT, consent.checked ? "1" : "0"); } catch (e) {}
  });
  sendBtn.addEventListener("click", function() {
    if (busy) stopStream(); else send();
  });
  reset.addEventListener("click", function() {
    document.getElementById("research-form").reset();
    saveResearchIdentity(null);
    messages = [];
    sessionId = newSessionId();
    // 只移除消息节点，保留空状态元素（原实现清空 innerHTML 会把 #empty 一起删掉）
    Array.prototype.slice.call(thread.querySelectorAll(".msg-row, .msg.user")).forEach(function(node) {
      if (node.parentNode) node.parentNode.removeChild(node);
    });
    thread.style.display = "flex";
    empty.style.display = "flex";
    document.body.classList.remove("has-messages");
    try { localStorage.removeItem(STORE); localStorage.removeItem(SESSION); } catch (e) {}
    setBotMood("idle");
    updateSend();
  });
  updateSend();
})();
</script>
</body>
</html>`;

writeFileSync(join(HERE, "chat.html"), html);
process.stdout.write(`console chat built: agent/console/chat.html (${(html.length / 1024).toFixed(1)} KB)\n`);
