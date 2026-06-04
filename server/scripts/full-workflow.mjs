// 完整工作流测试：建项目 → 加 agent → 发消息 → 触发摘要压缩 → 验证链路
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdirSync } from 'node:fs';

const BASE = 'http://localhost:4000';
mkdirSync('./output', { recursive: true });

async function jsonReq(path, options = {}) {
  const res = await fetch(BASE + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${options.method ?? 'GET'} ${path} -> ${res.status}: ${body}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

function subscribeSSE(projectId) {
  return new Promise((resolve, reject) => {
    const url = `${BASE}/projects/${projectId}/stream`;
    const ac = new AbortController();
    const events = [];
    fetch(url, { signal: ac.signal })
      .then(async (res) => {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        const process = async () => {
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              buf += decoder.decode(value, { stream: true });
              let idx;
              while ((idx = buf.indexOf('\n\n')) !== -1) {
                const frame = buf.slice(0, idx);
                buf = buf.slice(idx + 2);
                const lines = frame.split('\n');
                let event = 'message';
                let data = '';
                for (const line of lines) {
                  if (line.startsWith('event:')) event = line.slice(6).trim();
                  else if (line.startsWith('data:')) data += line.slice(5).trim();
                }
                if (data) events.push({ event, data: JSON.parse(data) });
              }
            }
          } catch (e) {
            if (e.name !== 'AbortError') reject(e);
          }
        };
        process();
        resolve(events);
      })
      .catch(reject);
    setTimeout(() => ac.abort(), 30000);
    return () => ac.abort();
  });
}

const FILL = 'A'.repeat(300);

async function main() {
  console.log('\n🚀 === Relay 完整工作流测试 ===\n');

  // [1] 建项目 (小 budget 容易触发)
  console.log('[1] 创建测试项目 (budget=800, max=5, trigger=0.5)');
  const proj = (await jsonReq('/api/projects', {
    method: 'POST',
    body: JSON.stringify({ name: 'Full Workflow Test - ' + Date.now() }),
  })).data;
  const pid = proj.id;
  console.log('  ✓ projectId =', pid);

  // [2] 调小 budget
  console.log('\n[2] 设置小 budget 方便触发截断');
  const updated = (await jsonReq(`/api/projects/${pid}`, {
    method: 'PATCH',
    body: JSON.stringify({ contextBudget: 800, maxContextMessages: 5, summarizeTrigger: 0.5 }),
  })).data;
  console.log(`  ✓ budget=${updated.contextBudget}, max=${updated.maxContextMessages}, trigger=${updated.summarizeTrigger}`);

  // [3] 加 echo agent
  console.log('\n[3] 添加 echo agent');
  const presets = (await jsonReq('/agents/presets')).data;
  const echo = presets.find((p) => p.name === 'echo');
  const agent = (await jsonReq(`/api/projects/${pid}/agents`, {
    method: 'POST',
    body: JSON.stringify({ name: 'echo', kind: echo.kind, command: echo.command, argsTemplate: echo.argsTemplate }),
  })).data;
  console.log('  ✓ agentId =', agent.id);

  // [4] 订阅 SSE
  console.log('\n[4] 打开 SSE 订阅');
  const ssePromise = subscribeSSE(pid);

  // [5] 发消息（发足够多条触发摘要）
  console.log('\n[5] 发 8 条长消息（预计触发摘要）');
  for (let i = 0; i < 8; i++) {
    await jsonReq(`/api/projects/${pid}/messages`, {
      method: 'POST',
      body: JSON.stringify({ sender: 'user', senderName: `user-${i}`, content: FILL }),
    });
  }
  console.log('  ✓ 8 条消息已发送');

  // [6] 发一条带 @ 的消息触发调度
  console.log('\n[6] 发 @echo 触发 agent 调度（并可能触发摘要）');
  await jsonReq(`/api/projects/${pid}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      sender: 'user',
      senderName: 'tester',
      content: `@echo 帮我做个总结`,
    }),
  });

  // 等 SSE 收完
  console.log('\n[7] 等待 SSE 事件...');
  const sseEvents = await ssePromise;
  const msgStarts = sseEvents.filter((e) => e.event === 'message_start').length;
  const msgDones = sseEvents.filter((e) => e.event === 'message_done').length;
  const summaries = sseEvents.filter((e) => e.event === 'summary_created').length;
  console.log(`  SSE 事件统计: message_start=${msgStarts}, message_done=${msgDones}, summary_created=${summaries}`);

  // [8] 检查 context-usage
  console.log('\n[8] 查询 context-usage');
  const usage = (await jsonReq(`/api/projects/${pid}/context-usage`)).data;
  console.log(`  totalMessages=${usage.totalMessages}, kept=${usage.kept}, omitted=${usage.omitted}, ` +
    `usedTokens=${usage.usedTokens}, budget=${usage.budget}, truncated=${usage.truncated}, fromSummary=${usage.fromSummary}`);

  // [9] 检查消息列表
  console.log('\n[9] 消息列表（最近 5 条）');
  const msgs = (await jsonReq(`/api/projects/${pid}/messages`)).data;
  const recent = msgs.slice(-5);
  for (const m of recent) {
    const preview = m.content.slice(0, 60).replace(/\n/g, ' ');
    console.log(`  [${m.senderName}] ${preview}${m.content.length > 60 ? '...' : ''}`);
  }

  // [10] 检查 summaries
  console.log('\n[10] 查询 summaries');
  const summariesList = (await jsonReq(`/api/projects/${pid}/summaries`)).data;
  if (summariesList.length > 0) {
    for (const s of summariesList) {
      console.log(`  ✓ summary #${s.id}: ${s.messageIds.length} 条消息压缩为 ${s.summary.length} chars (${s.tokenCount} tokens)`);
      console.log(`    摘要内容: ${s.summary.slice(0, 100)}...`);
    }
  } else {
    console.log('  - 暂无摘要（trigger=0.5，当前用量比可能还没到阈值）');
  }

  // [11] 验证摘要被 agent 上下文使用
  if (summariesList.length > 0) {
    const lastEchoMsg = msgs.filter((m) => m.senderName === 'echo').at(-1);
    if (lastEchoMsg) {
      const hasSummary = lastEchoMsg.content.includes('以下是早期对话的摘要');
      console.log(`\n[11] 验证摘要出现在 agent 上下文中: ${hasSummary ? '✓ 是' : '✗ 否'}`);
    }
  }

  console.log('\n✅ === 工作流测试完成 ===');
  console.log(`   项目 ID: ${pid}  (可在 UI 中打开查看)`);
}

main().catch((e) => {
  console.error('\n❌ FATAL:', e.message);
  process.exit(1);
});
