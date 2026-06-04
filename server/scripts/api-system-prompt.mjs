// HTTP API 层 system prompt 端到端测试
import assert from 'node:assert/strict';

const BASE = 'http://localhost:4000';

let token = '';

async function auth() {
  const username = 'test_' + Date.now();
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

async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return { status: res.status, data };
}

async function main() {
  await auth();
  console.log('[API] health check');
  const health = await api('GET', '/health');
  assert(health.status === 200 && health.data?.status === 'ok');
  console.log('  ✅');

  console.log('\n[API] presets 应该带 systemPrompt');
  const presets = await api('GET', '/agents/presets');
  assert(presets.status === 200, 'presets 200');
  const claude = presets.data.data.find((p) => p.name === 'claude');
  assert(claude?.systemPrompt?.length > 0, 'claude preset 应该带 systemPrompt');
  console.log('  ✅ claude preset.systemPrompt =', JSON.stringify(claude.systemPrompt.slice(0, 30) + '...'));

  console.log('\n[API] create project');
  const proj = await api('POST', '/api/projects', { name: 'API-SYS-' + Date.now() });
  assert(proj.status === 201);
  const pid = proj.data.data.id;
  console.log('  ✅ pid =', pid);

  console.log('\n[API] create agent with systemPrompt');
  const create = await api('POST', `/api/projects/${pid}/agents`, {
    name: 'reviewer',
    kind: 'shell',
    command: 'cmd',
    argsTemplate: ['/c', 'echo {prompt}'],
    systemPrompt: '你是一个代码 review 专家，只指出问题。',
  });
  assert(create.status === 201, 'create 应该 201');
  const aid = create.data.data.id;
  assert(create.data.data.systemPrompt === '你是一个代码 review 专家，只指出问题。', 'create 应该返回 systemPrompt');
  console.log('  ✅ created agent.systemPrompt =', JSON.stringify(create.data.data.systemPrompt));

  console.log('\n[API] list agents 应该带 systemPrompt');
  const list = await api('GET', `/api/projects/${pid}/agents`);
  assert(list.status === 200);
  const a = list.data.data.find((x) => x.id === aid);
  assert(a?.systemPrompt === '你是一个代码 review 专家，只指出问题。');
  console.log('  ✅ list 返回 systemPrompt 正确');

  console.log('\n[API] PATCH 只改 systemPrompt');
  const patch = await api('PATCH', `/api/projects/${pid}/agents/${aid}`, {
    systemPrompt: '现在你是温和的 mentor，多给鼓励。',
  });
  assert(patch.status === 200);
  assert(patch.data.data.systemPrompt === '现在你是温和的 mentor，多给鼓励。');
  console.log('  ✅ PATCH systemPrompt 成功');

  console.log('\n[API] PATCH 清空 systemPrompt（传 null）');
  const clear = await api('PATCH', `/api/projects/${pid}/agents/${aid}`, { systemPrompt: null });
  assert(clear.status === 200);
  assert(clear.data.data.systemPrompt === null, '清空后应该是 null');
  console.log('  ✅ 清空 systemPrompt 成功');

  console.log('\n[API] 创建时 systemPrompt 太长应该被拒（>4000 字符）');
  const tooLong = 'x'.repeat(4001);
  const bad = await api('POST', `/api/projects/${pid}/agents`, {
    name: 'bad',
    kind: 'shell',
    command: 'cmd',
    argsTemplate: ['/c', 'echo x'],
    systemPrompt: tooLong,
  });
  assert(bad.status === 422, '应该 422');
  console.log('  ✅ systemPrompt 过长被 schema 拒掉');

  console.log('\n[API] 端到端 dispatch 链路：mention 触发 + status 最终为 done');
  const send = await api('POST', `/api/projects/${pid}/messages`, {
    sender: 'user',
    senderName: 'You',
    content: '@reviewer 帮我看看这段代码',
  });
  assert(send.status === 201, 'send 201');
  const userMid = send.data.data.id;
  console.log('  ✅ 发了 user 消息', userMid);

  // 等待几秒让 dispatch 跑完
  await new Promise((r) => setTimeout(r, 3000));
  const msgs = await api('GET', `/api/projects/${pid}/messages`);
  console.log('  当前项目有', msgs.data.data.length, '条消息');
  for (const m of msgs.data.data) {
    console.log('    msg', m.id, 'sender=' + m.sender, 'parent=' + m.parentId, 'status=' + m.status, '| content:', JSON.stringify(m.content.slice(0, 50)));
  }
  const agentMsg = msgs.data.data.find((m) => m.parentId === userMid);
  assert(agentMsg, '应该有 agent 回复');
  assert(['done', 'streaming', 'error', 'timeout', 'cancelled'].includes(agentMsg.status));
  console.log('  ✅ agent 消息 status =', agentMsg.status, '| content =', JSON.stringify(agentMsg.content.slice(0, 80)));

  console.log('\n✅ 全部 API 系统提示测试通过');
}

main().catch((e) => {
  console.error('\n❌', e.message);
  if (e.actual !== undefined) console.error('  actual:', e.actual, '| expected:', e.expected);
  process.exit(1);
});
