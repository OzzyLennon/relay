import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = 'http://localhost:4000';

let token = '';
async function auth() {
  const username = 'goal_complex_' + Date.now();
  const password = 'testpass123';
  await fetch(`${BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const json = await res.json();
  token = json.data.token;
}

async function api(path, method = 'GET', body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text}`);
  return { status: res.status, body: json };
}

async function main() {
  await auth();

  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  复杂 Goal 模式测试：分析 relay 项目的需求分析');
  console.log('═══════════════════════════════════════════════════════════════\n');

  console.log('[1] 创建项目...');
  const proj = await api('/api/projects', 'POST', { name: 'GOAL-COMPLEX-' + Date.now() });
  const pid = proj.body.data.id;
  console.log(`   pid: ${pid}\n`);

  console.log('[2] 创建 smart-worker shell agent...');
  const agent = await api(`/api/projects/${pid}/agents`, 'POST', {
    name: 'analyst',
    kind: 'shell',
    type: 'general',
    command: 'node',
    argsTemplate: ['server/scripts/smart-worker.mjs'],
    cwd: projectRoot,
  });
  const aid = agent.body.data.id;
  console.log(`   agent id: ${aid}\n`);

  console.log('[3] 创建复杂 Goal（5 轮迭代）...');
  const goalDescription = `分析项目 ${projectRoot} 的代码架构，输出一份完整的需求分析报告。

报告应包含：
1. 项目功能完整性评估
2. 核心模块（goals, bridge, skills, MCP）的工作原理
3. 数据流和状态机
4. 架构优势与风险点
5. 改进建议

整个分析应该分多轮进行，每轮聚焦一个主题，逐步深入。`;

  const goal = await api(`/api/projects/${pid}/goals`, 'POST', {
    agentId: aid,
    title: '完整需求分析 relay',
    description: goalDescription,
    maxRounds: 5,
  });
  const gid = goal.body.data.id;
  console.log(`   goal id: ${gid}\n`);

  console.log('[4] 启动 Goal...');
  await api(`/api/projects/${pid}/goals/${gid}/start`, 'POST');
  console.log('   启动成功！Goal 进入自主循环模式\n');

  console.log('─────────────────────────────────────────────────────────────');
  console.log('  等待 Goal 循环执行（每轮约 2-3 秒）...');
  console.log('─────────────────────────────────────────────────────────────\n');

  let lastRound = 0;
  const startTime = Date.now();
  let lastGoalState = null;

  for (let i = 0; i < 60; i++) {
    await sleep(2500);

    const g = await api(`/api/projects/${pid}/goals/${gid}`);
    const data = g.body.data;

    if (data.currentRound !== lastRound) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`\n┌─── Round ${data.currentRound} / ${data.maxRounds}  (${elapsed}s) ───┐`);

      if (data.subtasks && data.subtasks.length > 0) {
        const done = data.subtasks.filter((s) => s.status === 'done').length;
        console.log(`│ 子目标进度: ${done}/${data.subtasks.length}`);
        data.subtasks.forEach((s) => {
          const mark = s.status === 'done' ? '☑' : '☐';
          console.log(`│   ${mark} ${s.description.slice(0, 60)}`);
        });
      }

      if (data.progressReport) {
        const lines = data.progressReport.split('\n').slice(0, 3);
        console.log(`│`);
        console.log(`│ 进度:`);
        lines.forEach((l) => console.log(`│   ${l.slice(0, 70)}`));
      }
      console.log(`└${'─'.repeat(50)}┘`);

      lastRound = data.currentRound;
    }

    if (data.status === 'completed' || data.status === 'failed' || data.status === 'cancelled') {
      console.log(`\n✓ Goal 最终状态: ${data.status}`);
      lastGoalState = data;
      break;
    }
  }

  if (!lastGoalState) {
    console.log('\n⚠ 超时，获取最终状态...');
    lastGoalState = (await api(`/api/projects/${pid}/goals/${gid}`)).body.data;
  }

  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log('  最终结果');
  console.log('═══════════════════════════════════════════════════════════════\n');

  console.log(`状态: ${lastGoalState.status}`);
  console.log(`轮次: ${lastGoalState.currentRound} / ${lastGoalState.maxRounds}`);

  const finalSubtasks = lastGoalState.subtasks ?? [];
  const done = finalSubtasks.filter((s) => s.status === 'done').length;
  console.log(`子目标完成: ${done}/${finalSubtasks.length}`);

  if (lastGoalState.rollingSummary) {
    console.log(`\n✓ Rolling summary 已生成 (${lastGoalState.rollingSummary.length} 字符):`);
    console.log('─'.repeat(60));
    console.log(lastGoalState.rollingSummary);
    console.log('─'.repeat(60));
  } else {
    console.log(`\n⚠ Rolling summary 为空 (期望在 round=3 时触发)`);
  }

  if (lastGoalState.progressReport) {
    console.log(`\n最终进度报告:\n${lastGoalState.progressReport}`);
  }

  const messages = await api(`/api/projects/${pid}/messages`);
  const goalMessages = messages.body.data.filter((m) => m.sender === 'goal');
  console.log(`\n共生成 ${goalMessages.length} 条 goal 消息`);

  if (goalMessages.length > 0) {
    console.log(`\n所有 5 条 goal 消息的内容长度:`);
    goalMessages.forEach((m, i) => {
      const contentPreview = m.content.slice(0, 100).replace(/\n/g, ' ');
      console.log(`  [${i + 1}] ${m.content.length} 字符 - 预览: ${contentPreview}...`);
    });

    const lastMsg = goalMessages[goalMessages.length - 1];
    console.log(`\n最后一条消息完整内容 (${lastMsg.content.length} 字符):`);
    console.log('─'.repeat(60));
    console.log(lastMsg.content);
    console.log('─'.repeat(60));
  }

  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log(`  ${done === finalSubtasks.length ? '✅ 所有子目标完成' : '⚠ 部分子目标未完成'}`);
  console.log(`  耗时: ${((Date.now() - startTime) / 1000).toFixed(1)}s`);
  console.log('═══════════════════════════════════════════════════════════════\n');

  if (lastGoalState.status !== 'completed') process.exit(1);
}

main().catch((e) => { console.error('错误:', e); process.exit(1); });
