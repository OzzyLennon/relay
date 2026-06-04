<div align="center">

# 🏃 Relay

**把本地 Claude Code、Codex CLI 和其他 shell agent 拉进同一个项目，靠 `@` 接力共享上下文。**

[快速开始](#-快速开始) · [功能](#-核心特性) · [架构](#-架构) · [CHANGELOG](./CHANGELOG.md) · [Eval 框架](./server/eval/README.md)

![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Node: ≥18](https://img.shields.io/badge/node-%E2%89%A518-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![Status: 0.1.0](https://img.shields.io/badge/status-0.1.0-orange)

</div>

---

## 这是什么？

如果你本地同时装了 Claude Code、Codex CLI、或者别的 shell-based agent 工具，你大概遇到过这种场景：

- A agent 调研出来一堆东西，B agent 想接着用 — 但 context 不互通，要手动复制粘贴
- 一个任务分多步，想让多个 agent 分工协作 — 但每个 agent 是个独立 CLI，没法直接调度
- 跑一个 multi-round 的研究任务 — 第一轮跑完，人工把它输出塞进第二轮的 prompt

Relay 想解决的就是 **"agent 之间没法无缝接力"** 这件事。它是一个本地服务器，把多个 agent 接进同一个 project，**用 `@mention` 触发协作**，上下文自动接力。

跑一个 demo：

```
@claude 帮我看一下 server/src/bridge/agent-runner.ts 的错误处理流程
@codex  把上面说的几个边界 case 补成单测
@claude 再 review 一下 codex 写的测试
```

三条消息，三个 agent，**所有上下文自动串联**。

---

## ✨ 核心特性

- 🏃 **@ 接力调度** — `@claude` `@codex` `@echo` 点名 agent，前一个 agent 的输出成为后一个的输入
- 🎯 **Goal 自主多轮** — 丢一个目标描述进去，agent 自己跑多轮，每轮把上轮 progress 接进下一轮 prompt
- 🧰 **Skills（项目 / 全局）** — 常用 prompt 模板存成 skill，agent 调用起来跟用工具一样
- 🔌 **MCP 协议** — 接 Model Context Protocol server，stdio 进程池自动管理
- 🧪 **Eval 框架** — JSON 写 test case、跑 agent、检查输出，回归门禁 + 可选 LLM-as-judge
- 📊 **前端流** — SSE 订阅、Markdown 渲染、代码高亮、SSE 自动重连、typing 动画
- 💾 **数据本地** — 存 SQLite，跑在你自己的机器上

---

## 🚀 快速开始

### 前置

- Node.js ≥ 18
- 一个能跑的 shell agent（推荐 `claude`、`codex`、或者随便哪个 echo 脚本先试试）

### 1. 启动后端

```bash
cd server
npm install
cp .env.example .env       # 改不改都行，默认值就能跑
npm run dev                # 起在 :4000
```

### 2. 启动前端（另一个终端）

```bash
cd web
npm install
npm run dev                # 起在 :5173
```

打开 `http://localhost:5173`，注册个号、建个项目、加个 agent、发条 `@echo hello world` 试试。

### 3.（可选）启动 TUI

```bash
cd tui
npm install
npm run build
npm start                  # 或 node dist/index.js
```

### 4.（可选）跑回归测试

```bash
cd server
npm run typecheck          # 0 错误
npm run eval               # 3/3 通过
node scripts/smoke.mjs     # 端到端 dispatch
node scripts/skills-crud.mjs
node scripts/mcp-health.mjs
node scripts/retry-cancel.mjs
```

完整测试矩阵见 [CHANGELOG.md §验证](./CHANGELOG.md#验证)。

---

## 🧱 架构

```
┌────────────────────────────────────────────────────────────────┐
│  Web (React + Vite)              TUI (Node + blessed)         │
│  SSE 订阅 / Markdown 渲染       SSE 订阅 / 终端渲染           │
└──────────────┬─────────────────────────────────────────────────┘
               │  HTTP / SSE
┌──────────────▼─────────────────────────────────────────────────┐
│  Relay Server (Express + TypeScript)                            │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐        │
│  │  Auth    │  │ Projects │  │ Messages │  │  Goals   │        │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘        │
│  ┌──────────────────────────────────────────────────────┐      │
│  │  Mention Router  ──▶  Agent Runner (shared retry)    │      │
│  │  (@claude hello)        with hooks:                  │      │
│  │                          isCancelled / acquireAbort  │      │
│  │                          onChunk / onRetryStart      │      │
│  │                          onComplete                  │      │
│  └──────────────────────────────────────────────────────┘      │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐          │
│  │  Skills      │  │  MCP Client  │  │  Summarizer  │          │
│  │  (project +  │  │  (stdio pool)│  │  (rolling)   │          │
│  │   global)    │  │              │  │              │          │
│  └──────────────┘  └──────────────┘  └──────────────┘          │
│  ┌──────────────────────────────────────────────────────┐      │
│  │  SQLite (better-sqlite3)                             │      │
│  └──────────────────────────────────────────────────────┘      │
└──────────────┬─────────────────────────────────────────────────┘
               │  spawn
┌──────────────▼─────────────────────────────────────────────────┐
│  External CLI Agents                                            │
│  claude / codex / gemini / any shell 工具                       │
└────────────────────────────────────────────────────────────────┘
```

整套跑起来是三个进程，各自独立：
- **后端**（`server/`）— Express + TS + SQLite，跑在 `:4000`
- **Web**（`web/`）— React + Vite，跑在 `:5173`，SSE 订阅
- **TUI**（`tui/`）— Node + blessed，终端版，远程 SSH 也能用

---

## 📚 功能详解

### 1. @ 接力调度

每条消息可以是纯文本，也可以用 `@agentname` 点名。前一个 agent 的输出**自动**拼到下一个的 context 里。

```typescript
// 简化版 dispatch 流程
mention-router.ts → agent-runner.ts
   ↓
buildContextPrompt(projectName, history, userMessage, systemPrompt)
   ↓
agent.run(prompt, { signal, hooks })
   ↓
hooks.onChunk  → messagesRepo.appendChunk
hooks.onComplete → messagesRepo.updateStatus(done/error/timeout)
```

详见 [`server/src/bridge/mention-router.ts`](./server/src/bridge/mention-router.ts) 和 [`agent-runner.ts`](./server/src/bridge/agent-runner.ts)。

### 2. Goal 自主多轮

在 @mention 之上加一层：给一个目标描述，agent 自己跑多轮，每轮把 progress 塞进下一轮 prompt，直到完成或达到 maxRounds。

```bash
node scripts/complex-goal.mjs   # 跑一个 5 轮的 demo
```

实现：[`server/src/goals/goal-loop.ts`](./server/src/goals/goal-loop.ts)。

### 3. Skills

两种作用域：
- **project skill** — 跟 project 走，project 删了就没了
- **global skill** — 用户级别，所有 project 都能用

CRUD：[`server/src/skills/skills.controller.ts`](./server/src/skills/skills.controller.ts)，测试 [scripts/skills-crud.mjs](./server/scripts/skills-crud.mjs)。

### 4. MCP

接 Model Context Protocol server（stdio 模式）。`agent-health.ts` 跟踪每个 agent 的最近响应，失败 30s 后重试。详见 [server/src/mcp/](./server/src/mcp/)。

### 5. Eval 框架

写 JSON test case、跑 agent、检查输出。详见 [server/eval/README.md](./server/eval/README.md)。

```bash
npm run eval                       # 跑所有 case
npm run eval -- --only echo-hello  # 只跑一个
npm run eval -- --json-out r.json  # CI 友好输出
npm run eval -- --judge-script my-judge.ts  # 启用 LLM-as-judge
```

### 6. 前端流

- `useStream` hook 带 SSE 自动重连（指数退避 1s → 30s）
- `MarkdownRenderer` 渲染 markdown + GitHub dark 代码高亮
- `ChatView` 智能 auto-scroll：用户离开底部不打扰，回到时显示「↓ N 条新消息」
- Topbar 4 态连接灯（已连接 / 连接中 / 重连中 #N / 未连接）

---

## 🗂️ 目录结构

```
multi-agent-hub/
├── server/                    # 后端（Express + TypeScript + SQLite）
│   ├── src/
│   │   ├── agents/            # agent CRUD
│   │   ├── auth/              # 注册 / 登录
│   │   ├── bridge/            # 调度核心（mention router、agent runner、MCP）
│   │   ├── eval/              # 评估框架库
│   │   ├── goals/             # Goal 自主多轮
│   │   ├── messages/          # 消息 + 流
│   │   ├── projects/          # 项目 CRUD
│   │   ├── skills/            # Skills（项目 / 全局）
│   │   ├── stream/            # SSE
│   │   ├── summaries/         # 滚动摘要
│   │   ├── db.ts              # SQLite 连接
│   │   └── index.ts           # 入口
│   ├── eval/                  # 评估框架
│   │   ├── cases/             # test case JSON
│   │   └── README.md          # 详细文档
│   └── scripts/               # 集成测试 / demo
├── web/                       # 前端（React + Vite）
│   └── src/
│       ├── components/        # ChatView / Composer / GoalPanel ...
│       ├── useStream.ts       # SSE hook（带重连）
│       ├── MarkdownRenderer.tsx
│       └── App.tsx
├── tui/                       # 终端 UI（Node + blessed）
├── .github/                   # （暂无）CI / issue 模板
├── .gitignore
├── .gitattributes
├── CHANGELOG.md
├── LICENSE                    # MIT
└── README.md
```

---

## 🛠️ 开发

### 跑测试

```bash
cd server
npm run typecheck              # 0 错误
npm run eval                   # 3/3
node scripts/smoke.mjs
node scripts/retry-cancel.mjs
node scripts/skills-crud.mjs   # 30/30
node scripts/mcp-health.mjs    # 23/23
npx tsx scripts/goal-parse.test.ts  # 71/71

cd ../web
npm run typecheck              # 0 错误
npm run build
```

### 加一个 test case

在 [`server/eval/cases/`](./server/eval/cases/) 写一个 JSON：

```json
{
  "id": "claude-fizzbuzz",
  "agent": "claude",
  "prompt": "Print FizzBuzz for 1 to 15.",
  "expect": [
    { "type": "success" },
    { "type": "contains", "value": "FizzBuzz" },
    { "type": "regex", "pattern": "^1\\n2\\nFizz\\n4\\nBuzz\\nFizz\\n7" }
  ]
}
```

跑 `npm run eval` 验证。

### 加一个 check 类型

1. 在 [`server/src/eval/types.ts`](./server/src/eval/types.ts) 加 Zod schema
2. 在 [`server/src/eval/checks.ts`](./server/src/eval/checks.ts) 加 case
3. TypeScript 编译器会告诉你漏了哪

### 加一个 agent preset

在 [`server/src/bridge/agent-presets.ts`](./server/src/bridge/agent-presets.ts) 加一项 `{ name, kind, command, argsTemplate, ... }`。前端会自动列出来。

---

## 📦 技术栈

后端用 TypeScript 5 + Express + better-sqlite3 + Zod，跑在 Node 18+。前端是 React 18 + Vite，配 react-markdown 和 highlight.js。TUI 用 blessed，远程 SSH 也能跑。SSE 负责实时流、REST 负责 CRUD、MCP（stdio）负责接外部工具。数据存 SQLite，默认路径 `server/data/hub.db`。

---

## 🗺️ Roadmap

- [x] P1 输出文件硬化 / 滚动摘要 / Goal round env var
- [x] P2 Skills CRUD / MCP 健康
- [x] P3 Goal 解析测试 / mention-router 去重
- [x] P4 Eval 框架 / 前端流增强
- [ ] P5（候选）多用户协作、agent marketplace、CLI 多语言 SDK
- [ ] P6（候选）RAG 集成、长 session 自动分片

详细历史见 [CHANGELOG.md](./CHANGELOG.md)。

---

## 🤝 贡献

PR / issue 都欢迎。现在还没配 CI，本地跑完下面这套再开 PR：

```bash
cd server && npm run typecheck && npm run eval && node scripts/skills-crud.mjs && node scripts/mcp-health.mjs
cd ../web && npm run typecheck && npm run build
```

---

## 📄 许可

[MIT](./LICENSE) © 2026 Relay Contributors

---

<div align="center">

🏃 用着顺手就 ⭐ 一下

</div>
