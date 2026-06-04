# Changelog

All notable changes to Relay (multi-agent-hub), organized by phase. The format is loosely
based on [Keep a Changelog](https://keepachangelog.com/), and this project does
not yet follow SemVer (still on `0.1.0`).

## [Unreleased] — P1 → P4 整合改进

按 4 个阶段组织。所有改动都已合并到主分支并通过 `npm run typecheck` + `npm run eval`（3/3）。

### P4 — Eval 框架 + 前端流增强

#### P4-#8 Agent 评估框架

- 新增 `server/eval/` 模块（[types](./server/eval/README.md) / [checks](./server/src/eval/checks.ts) / [client](./server/src/eval/client.ts) / [runner](./server/src/eval/runner.ts) / [report](./server/src/eval/report.ts) / [loader](./server/src/eval/loader.ts)）
- 8 种 check 类型：`success` / `finished` / `contains` / `not_contains` / `regex` / `timeout_within` / `min_output_chars` / `max_retries` / `judge`
- 每个 case 跑在**独立 project** 里，session 互不污染
- CLI 入口 [`scripts/eval.ts`](./server/scripts/eval.ts)，`npm run eval` 一键跑
- 3 个示例 case 在 [`server/eval/cases/`](./server/eval/cases/)：`echo-greets-back` / `echo-long-payload` / `echo-case-insensitive`，**当前 3/3 通过**
- **LLM-as-judge hook**：`judge` 类型 check 收口在 schema 里但**默认不接**，需通过 `--judge-script` 注入自定义 `JudgeRunner` 才生效，避免引入 LLM 副作用
- 详细文档：[`server/eval/README.md`](./server/eval/README.md)

#### P4-#9 前端流增强

- **Markdown 渲染 + 代码高亮**：[`MarkdownRenderer.tsx`](./web/src/components/MarkdownRenderer.tsx)（`react-markdown` + `remark-gfm` + `rehype-highlight` + `highlight.js` / github-dark）
  - 流式时 `streaming=true` 跳过 `rehype-highlight`（每 chunk 重新 tokenize 太贵）
  - `React.memo` 避免父组件 rerender 时反复 re-parse
  - 自定义 `<pre>` 渲染，header 放「📋 复制代码」按钮（1.5s ✓ 反馈）
- **SSE 自动重连**：[`useStream.ts`](./web/src/useStream.ts) 暴露 4 态 `status` + `reconnectAttempt`，指数退避 [1s, 2s, 4s, 8s, 16s, 30s]
- **智能 auto-scroll**：[`ChatView.tsx`](./web/src/components/ChatView.tsx) 用 `useLayoutEffect` 决定是否贴底（不打扰用户阅读），离开底部时显示「↓ N 条新消息」浮动按钮
- **Typing 动画**：1.2s 呼吸圆点 + 「正在输入」文字提示
- Topbar 4 态连接灯（🟢 已连接 / 🟡 连接中 / 🟡 重连中 #N / ⚫ 未连接）

### P3 — 质量 / 去重

#### P3-#6 Goal output parsing 边界测试

- [`scripts/goal-parse.test.ts`](./server/scripts/goal-parse.test.ts)：71 个断言覆盖空内容 / 缺闭合标签 / 多个 `[PROGRESS]` / subtask 大小写 / 前后空白 / 特殊字符 / 长内容 / `---` 截断等边界
- 从 [goal-loop.ts](./server/src/goals/goal-loop.ts) 导出 `parseGoalResponse` + `extractProgressSections` 供测试
- **结果：71/71 通过** ✅

#### P3-#7 mention-router / agent-runner 去重

- 之前 `mention-router.ts` 和 `agent-runner.ts` 各自维护一份 `runAgentWithRetry`（~100 行重复代码）
- 在 [`agent-runner.ts`](./server/src/bridge/agent-runner.ts) 上加 5 个 hook：`isCancelled` / `acquireAbort` / `onChunk` / `onRetryStart` / `onComplete`
- [`mention-router.ts`](./server/src/bridge/mention-router.ts) 删本地 `runAgentWithRetry`，改用 `buildDispatchHooks(ctx)` 传 side effects
- **净减少 ~50 行**，回归全过：smoke / retry-cancel / skills-crud / mcp-health / goal-parse

### P2 — Skills & MCP

#### P2-#4 Skills CRUD + project/global 区分

- Skills 支持两种作用域：**project**（跟 project 走，project 删了就没了）和 **global**（用户级别，所有 project 都能用）
- 完整 CRUD：create / read / update / delete / list（按作用域过滤）
- 测试覆盖：30/30 通过 ([`skills-crud.mjs`](./server/scripts/skills-crud.mjs))

#### P2-#5 MCP server 健康检查 + 进程池

- [`agent-health.ts`](./server/src/bridge/agent-health.ts) 跟踪每个 agent 的最近响应情况
- MCP stdio 进程池：避免每次 call 都 spawn / 杀进程，显著降低首次响应延迟
- 健康检查 + 自动恢复：失败的 server 隔离 30s 后重试
- 测试覆盖：23/23 通过 ([`mcp-health.mjs`](./server/scripts/mcp-health.mjs))

### P1 — 健壮性

#### P1-#1 输出文件硬化

- 解决 Windows `cmd.exe` stdout pipe 缓冲导致 agent 输出卡死的问题
- 抽象层 [`agent-spawn.ts`](./server/src/bridge/agent-spawn.ts) 统一 spawn 行为
- 引入 output file 机制：每个 spawn 把 stdout 写文件，child close 后从文件读全量输出
- 配合 `cmd /c` + 重定向，跨平台都稳定

#### P1-#2 Goal round env var 注入

- 之前 goal 多轮迭代用 `smart-worker.mjs` 的 state 文件传递上下文（脆弱、跨平台差）
- 改用环境变量 [`GOAL_ROUND`](./server/src/goals/goal-loop.ts) 注入当前轮次 + 累计 progress
- Agent 端只需读 env，无需碰文件
- 删了 `smart-worker.mjs`，启动少一个 IO 路径

#### P1-#3 Goal session window（滚动摘要）

- 之前 goal session 无限制增长，多轮后 context 爆炸
- [`summarizer.ts`](./server/src/bridge/summarizer.ts) 定期把早期 exchanges 压成摘要
- 触发条件：context 占用 ≥ 70% 时调用
- 前端 `contextUsage.fromSummary` 标志 + 「📝 已使用摘要压缩」提示

---

## 验证

每次 P1-P4 改动都跑过：

```bash
cd server
npm run typecheck              # 0 错误
npm run eval                   # 3/3 通过
node scripts/smoke.mjs         # 端到端 dispatch
node scripts/retry-cancel.mjs  # cancel / timeout / retry / cancel-non-running
node scripts/skills-crud.mjs   # 30/30
node scripts/mcp-health.mjs    # 23/23
cd ../web
npm run typecheck              # 0 错误
npm run build                  # 501 modules, ~11s
```

## 文件索引

| 关注点 | 位置 |
|---|---|
| Eval 框架总览 | [`server/eval/README.md`](./server/eval/README.md) |
| 前端流总览 | 根 [README.md](./README.md) §"前端流增强" |
| Eval 总览 | 根 [README.md](./README.md) §"评估框架（Eval）" |
| Goal rolling summary | [`server/src/bridge/summarizer.ts`](./server/src/bridge/summarizer.ts) |
| 共享 retry 引擎 | [`server/src/bridge/agent-runner.ts`](./server/src/bridge/agent-runner.ts) |
| Mention dispatch | [`server/src/bridge/mention-router.ts`](./server/src/bridge/mention-router.ts) |
| Goal 循环 | [`server/src/goals/goal-loop.ts`](./server/src/goals/goal-loop.ts) |
| Agent preset | [`server/src/bridge/agent-presets.ts`](./server/src/bridge/agent-presets.ts) |
| Skills / MCP | [`server/src/skills/`](./server/src/skills/) / [`server/src/mcp/`](./server/src/mcp/) |
| 前端 SSE hook | [`web/src/useStream.ts`](./web/src/useStream.ts) |
| Markdown 渲染 | [`web/src/components/MarkdownRenderer.tsx`](./web/src/components/MarkdownRenderer.tsx) |
| 聊天视图 | [`web/src/components/ChatView.tsx`](./web/src/components/ChatView.tsx) |
