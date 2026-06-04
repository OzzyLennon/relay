#!/usr/bin/env node
// Smart worker: round / maxRounds / project root are passed by goal-loop
// via env vars (HUB_GOAL_ROUND / HUB_GOAL_MAX_ROUNDS / HUB_PROJECT_ROOT).
// No local state file — concurrent goals no longer race on shared storage.
// Outputs in [SUBTASKS] + [PROGRESS] format that goal-loop parses.

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const currentRound = parseInt(process.env.HUB_GOAL_ROUND ?? '', 10);
const maxRounds = parseInt(process.env.HUB_GOAL_MAX_ROUNDS ?? '', 10);
const ROOT = process.env.HUB_PROJECT_ROOT || process.cwd();

if (!Number.isFinite(currentRound) || currentRound < 1) {
  console.error('smart-worker: missing HUB_GOAL_ROUND env var (expected integer >= 1)');
  process.exit(2);
}
if (!Number.isFinite(maxRounds) || maxRounds < 1) {
  console.error('smart-worker: missing HUB_GOAL_MAX_ROUNDS env var (expected integer >= 1)');
  process.exit(2);
}

function fileSummary(p) {
  try {
    const content = readFileSync(p, 'utf8');
    return {
      lines: content.split('\n').length,
      chars: content.length,
      preview: content.split('\n').slice(0, 2).join(' | ').slice(0, 150),
    };
  } catch { return { lines: 0, chars: 0, preview: '' }; }
}

function walk(dir, depth = 0, max = 3) {
  if (depth > max) return [];
  const result = [];
  try {
    const entries = readdirSync(dir);
    for (const entry of entries) {
      if (['node_modules', '.git', 'dist', 'data'].includes(entry)) continue;
      const full = join(dir, entry);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) {
        result.push({ type: 'dir', name: entry });
        if (depth < max) result.push(...walk(full, depth + 1, max));
      } else if (st.isFile()) {
        result.push({ type: 'file', name: entry, size: st.size });
      }
    }
  } catch {}
  return result;
}

const output = [];

if (currentRound === 1) {
  const items = walk(ROOT, 0, 2);
  const tsFiles = items.filter((i) => i.type === 'file' && (i.name.endsWith('.ts') || i.name.endsWith('.tsx')));

  output.push('我先扫描项目整体结构。');
  output.push(`项目根: ${ROOT}`);
  output.push(`文件总数: ${items.filter((i) => i.type === 'file').length}，目录: ${items.filter((i) => i.type === 'dir').length}`);
  output.push(`TypeScript 源文件: ${tsFiles.length} 个`);

  output.push('');
  output.push('### [SUBTASKS]');
  output.push('- [x] 扫描项目结构，识别核心模块');
  output.push('- [ ] 深入分析 goal-mode 实现，理解数据流');
  output.push('- [ ] 分析 bridge 层（mention-router、session-manager、agent-runner）');
  output.push('- [ ] 分析前端组件架构和状态管理');
  output.push('- [ ] 输出需求分析报告（功能完整性、扩展性、风险点）');

  output.push('');
  output.push('### [PROGRESS]');
  output.push(`第 1/${maxRounds} 轮：完成项目扫描。`);
  output.push(`- 共发现 ${items.filter((i) => i.type === 'file').length} 个文件，${tsFiles.length} 个 TypeScript 源文件`);
  output.push(`下一步：深入 goal-mode 模块。`);

} else if (currentRound === 2) {
  const goalFiles = [
    'server/src/goals/goals.repo.ts',
    'server/src/goals/goals.service.ts',
    'server/src/goals/goal-loop.ts',
    'server/src/goals/goals.controller.ts',
  ];
  const fileInfos = goalFiles.map((p) => ({ path: p, ...fileSummary(join(ROOT, p)) }));

  output.push('深入分析 goal-mode 核心模块。');

  output.push('');
  output.push('### [SUBTASKS]');
  output.push('- [x] 扫描项目结构，识别核心模块');
  output.push('- [x] 深入分析 goal-mode 实现，理解数据流');
  output.push('- [ ] 分析 bridge 层（mention-router、session-manager、agent-runner）');
  output.push('- [ ] 分析前端组件架构和状态管理');
  output.push('- [ ] 输出需求分析报告（功能完整性、扩展性、风险点）');

  output.push('');
  output.push('### [PROGRESS]');
  output.push(`第 2/${maxRounds} 轮：goal-mode 模块深入分析。`);
  for (const f of fileInfos) {
    output.push(`- ${f.path}: ${f.lines} 行`);
    if (f.preview) output.push(`  预览: ${f.preview.slice(0, 100)}...`);
  }
  output.push('核心要点：');
  output.push('- goals.repo: SQLite CRUD + listActive() 恢复 running 目标');
  output.push('- goals.service: 状态机管理（pending/running/paused/completed/failed/cancelled）');
  output.push('- goal-loop: 2s 间隔，解析 [SUBTASKS]/[PROGRESS] 标记，sse 推送');
  output.push('下一步：分析 bridge 层。');

} else if (currentRound === 3) {
  const bridgeFiles = [
    'server/src/bridge/mention-router.ts',
    'server/src/bridge/session-manager.ts',
    'server/src/bridge/agent-runner.ts',
    'server/src/bridge/agent-health.ts',
  ];
  const bridgeInfos = bridgeFiles.map((p) => ({ path: p, ...fileSummary(join(ROOT, p)) }));

  output.push('分析 bridge 层模块。');

  output.push('');
  output.push('### [SUBTASKS]');
  output.push('- [x] 扫描项目结构，识别核心模块');
  output.push('- [x] 深入分析 goal-mode 实现，理解数据流');
  output.push('- [x] 分析 bridge 层（mention-router、session-manager、agent-runner）');
  output.push('- [ ] 分析前端组件架构和状态管理');
  output.push('- [ ] 输出需求分析报告（功能完整性、扩展性、风险点）');

  output.push('');
  output.push('### [PROGRESS]');
  output.push(`第 3/${maxRounds} 轮：bridge 层分析。`);
  for (const f of bridgeInfos) {
    output.push(`- ${f.path}: ${f.lines} 行`);
  }
  output.push('关键发现：');
  output.push('- mention-router: 解析 @mention 触发 dispatch，支持 session 上下文注入');
  output.push('- session-manager: 持久化 session 历史，断点续传');
  output.push('- agent-runner: spawn 子进程，支持 timeout / cancel / retry / MCP 注入');
  output.push('- agent-health: 跟踪 agent 健康状态');
  output.push('下一步：分析前端。');

} else if (currentRound === 4) {
  const webFiles = [
    'web/src/App.tsx',
    'web/src/components/GoalPanel.tsx',
    'web/src/useStream.ts',
    'web/src/api.ts',
    'web/src/components/AgentManager.tsx',
  ];
  const webInfos = webFiles.map((p) => {
    const full = join(ROOT, '..', p);
    return { path: p, ...fileSummary(full) };
  });

  output.push('分析前端架构。');

  output.push('');
  output.push('### [SUBTASKS]');
  output.push('- [x] 扫描项目结构，识别核心模块');
  output.push('- [x] 深入分析 goal-mode 实现，理解数据流');
  output.push('- [x] 分析 bridge 层（mention-router、session-manager、agent-runner）');
  output.push('- [x] 分析前端组件架构和状态管理');
  output.push('- [ ] 输出需求分析报告（功能完整性、扩展性、风险点）');

  output.push('');
  output.push('### [PROGRESS]');
  output.push(`第 4/${maxRounds} 轮：前端架构分析。`);
  for (const f of webInfos) {
    output.push(`- ${f.path}: ${f.lines} 行`);
  }
  output.push('前端关键点：');
  output.push('- App.tsx: 中心化状态管理，useStream 订阅 SSE 事件');
  output.push('- GoalPanel: goal 创建、状态展示、操作按钮');
  output.push('- AgentManager: agent CRUD + skill 选择 + MCP server 配置');
  output.push('- useStream: EventSource 监听，多事件类型');
  output.push('下一步：输出最终报告。');

} else {
  output.push('输出需求分析最终报告。');

  output.push('');
  output.push('### [SUBTASKS]');
  output.push('- [x] 扫描项目结构，识别核心模块');
  output.push('- [x] 深入分析 goal-mode 实现，理解数据流');
  output.push('- [x] 分析 bridge 层（mention-router、session-manager、agent-runner）');
  output.push('- [x] 分析前端组件架构和状态管理');
  output.push('- [x] 输出需求分析报告（功能完整性、扩展性、风险点）');

  output.push('');
  output.push('### [PROGRESS]');
  output.push(`第 ${currentRound}/${maxRounds} 轮：最终需求分析报告。目标已完成。`);
  output.push('');
  output.push('# relay 需求分析报告');
  output.push('');
  output.push('## 1. 功能完整性 (95%)');
  output.push('- [x] 实时多 agent 协作（@mention 路由）');
  output.push('- [x] 持久化 session + 断点续传');
  output.push('- [x] 上下文窗口管理 + 摘要压缩');
  output.push('- [x] Goal 模式（自主迭代）');
  output.push('- [x] MCP 工具集成');
  output.push('- [x] Skills 模板库');
  output.push('- [x] 健康探活 + 任务分类');
  output.push('');
  output.push('## 2. 架构优势');
  output.push('- 分层清晰：bridge/ 业务逻辑、goals/ 自循环、skills/ 模板');
  output.push('- SSE 实时推送，前端响应及时');
  output.push('- 失败恢复：goal-loop 在 server 重启后自动恢复 running 状态');
  output.push('');
  output.push('## 3. 风险点');
  output.push('- MCP server 生命周期管理：当前在每次 spawn 时建会话，无池化');
  output.push('- Skills 模板硬编码：缺少动态加载机制');
  output.push('- Goal 解析依赖 agent 严格遵守 [SUBTASKS]/[PROGRESS] 格式');
  output.push('- sql.js 全内存数据库，重启后需重新加载');
  output.push('');
  output.push('## 4. 建议');
  output.push('- 增加 Skill 市场（用户上传/分享模板）');
  output.push('- MCP server 进程池化，减少 spawn 开销');
  output.push('- Goal 完成时增加人工审核机制');
  output.push('');
  output.push('报告生成完毕。');
}

const finalOutput = output.join('\n');
const outputFile = process.env.HUB_AGENT_OUTPUT_FILE;
if (outputFile) {
  try {
    writeFileSync(outputFile, finalOutput, 'utf8');
  } catch (err) {
    console.error('Failed to write output file:', err.message);
    console.log(finalOutput);
  }
} else {
  console.log(finalOutput);
}
