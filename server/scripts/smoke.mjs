// 端到端冒烟测试：发带 @ 的消息 → 后端解析 → spawn agent → 落库完成
// 注意：故意不依赖 SSE。Node fetch + ReadableStream body 在测试里收不到 SSE 事件，
// 改成轮询 messages API 验 agent 回复，避开这个历史坑。
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = 'http://localhost:4000';

let token = '';

async function auth() {
  const username = 'smoke_' + Date.now();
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

async function jsonReq(path, options = {}) {
  const res = await fetch(BASE + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${options.method ?? 'GET'} ${path} -> ${res.status}: ${body}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

async function pollForAgentReply(projectId, userMessageId, { timeoutMs = 8000, intervalMs = 200 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const messages = (await jsonReq(`/api/projects/${projectId}/messages`)).data;
    const agentMsg = messages.find((m) => m.parentId === userMessageId);
    if (agentMsg && agentMsg.status !== 'streaming') {
      return { agentMsg, allMessages: messages };
    }
    await sleep(intervalMs);
  }
  throw new Error(`轮询 ${timeoutMs}ms 仍未拿到 agent 最终状态`);
}

async function main() {
  await auth();
  console.log('[1] health');
  const health = await jsonReq('/health');
  console.log('  status =', health.status);

  console.log('\n[2] presets');
  const presets = (await jsonReq('/agents/presets')).data;
  const echo = presets.find((p) => p.name === 'echo');
  if (!echo) throw new Error('echo preset 缺失');
  console.log('  presets =', presets.map((p) => p.name).join(', '));

  console.log('\n[3] create project');
  const proj = (await jsonReq('/api/projects', {
    method: 'POST',
    body: JSON.stringify({ name: 'smoke-' + Date.now(), description: 'end-to-end smoke' }),
  })).data;
  const projectId = proj.id;
  console.log('  projectId =', projectId);

  console.log('\n[4] add echo agent');
  const agent = (await jsonReq(`/api/projects/${projectId}/agents`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'echo',
      kind: echo.kind,
      command: echo.command,
      argsTemplate: echo.argsTemplate,
    }),
  })).data;
  console.log('  agentId =', agent.id);

  console.log('\n[5] send @echo message');
  const sent = (await jsonReq(`/api/projects/${projectId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      sender: 'user',
      senderName: 'smoke',
      content: '@echo hello from end-to-end smoke test',
    }),
  })).data;
  const userMessageId = sent.id;
  console.log('  userMessageId =', userMessageId);

  console.log('\n[6] 轮询 agent 回复（避免依赖 SSE）');
  const { agentMsg, allMessages } = await pollForAgentReply(projectId, userMessageId);
  console.log('  total messages in project:', allMessages.length);
  console.log('  user message status:', allMessages.find((m) => m.id === userMessageId)?.status);
  console.log('  agent message:', JSON.stringify({
    id: agentMsg.id,
    sender: agentMsg.senderName,
    status: agentMsg.status,
    parentId: agentMsg.parentId,
    content: agentMsg.content.slice(0, 200),
  }));

  console.log('\n[7] 验证 dispatch 真的跑过');
  if (agentMsg.parentId !== userMessageId) throw new Error('agent.message.parentId 不匹配 user message');
  if (agentMsg.sender !== agent.id) throw new Error('agent.message.sender 不匹配 agent id');
  if (agentMsg.status !== 'done') throw new Error(`期望 status=done, 实际 status=${agentMsg.status}`);
  if (!agentMsg.content || !agentMsg.content.length) throw new Error('agent 消息内容为空');
  console.log('  ✅ parentId / sender / status=done / 非空 content 全部通过');

  console.log('\n[8] 不发 mention 就不该被 dispatch');
  const noMention = (await jsonReq(`/api/projects/${projectId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ sender: 'user', senderName: 'smoke', content: '纯文本，没 @ 任何 agent' }),
  })).data;
  await sleep(600);
  const msgsAfter = (await jsonReq(`/api/projects/${projectId}/messages`)).data;
  const orphans = msgsAfter.filter((m) => m.parentId === noMention.id);
  if (orphans.length > 0) throw new Error(`不该有回复，实际有 ${orphans.length} 条`);
  console.log('  ✅ 没 @ 的消息没触发 dispatch');

  console.log('\n✅ 端到端冒烟测试通过');
}

main().catch((e) => {
  console.error('\n❌', e.message);
  if (e.stack) console.error(e.stack);
  process.exit(1);
});
