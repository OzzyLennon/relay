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

async function api(path, method = 'GET', body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? {} : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text}`);
  return { status: res.status, body: json };
}

async function pollAgentDone(projectId, maxWaitMs = 8000) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const { body } = await api(`/api/projects/${projectId}/messages`);
    const msgs = body.data ?? [];
    const agentMsg = msgs.find((m) => m.senderName === 'echo' && m.status !== 'streaming');
    if (agentMsg) return agentMsg;
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

async function main() {
  await auth();
  console.log('[UNIT] sessionManager unit tests via API');
  console.log('');

  console.log('[1] health');
  const { body: health } = await api('/health');
  if (health.status !== 'ok') throw new Error('health failed');
  console.log('  [PASS]');

  console.log('[2] create project');
  const { body: projBody } = await api('/api/projects', 'POST', { name: 'session-test-' + Date.now() });
  const pid = projBody.data.id;
  console.log('  pid:', pid);

  console.log('[3] GET sessions (should be empty)');
  const { body: emptySessions } = await api(`/api/projects/${pid}/sessions`);
  if (!Array.isArray(emptySessions.data)) throw new Error('sessions not array');
  if (emptySessions.data.length !== 0) throw new Error(`expected 0 sessions, got ${emptySessions.data.length}`);
  console.log('  [PASS]');

  console.log('[4] create echo agent');
  const { body: agentBody } = await api(`/api/projects/${pid}/agents`, 'POST', {
    name: 'echo',
    kind: 'shell',
    type: 'general',
    command: 'cmd.exe',
    argsTemplate: ['/c', 'echo [AGENT] %INPUT%'],
  });
  const aid = agentBody.data.id;
  console.log('  agent id:', aid);

  console.log('[5] first message - should create session');
  const { body: msg1Body } = await api(`/api/projects/${pid}/messages`, 'POST', {
    content: '@echo hello world',
  });
  const msg1Id = msg1Body.data.id;
  console.log('  msg1 id:', msg1Id);

  const agentMsg1 = await pollAgentDone(pid, 6000);
  if (!agentMsg1) throw new Error('timeout waiting for first agent response');
  console.log('  agent status:', agentMsg1.status);
  if (agentMsg1.status !== 'done') throw new Error(`expected done, got ${agentMsg1.status}`);
  console.log('  [PASS] agent responded');

  console.log('[6] GET sessions - should have 1 session with 1 exchange');
  await new Promise((r) => setTimeout(r, 500));
  const { body: sessions1 } = await api(`/api/projects/${pid}/sessions`);
  if (sessions1.data.length !== 1) throw new Error(`expected 1 session, got ${sessions1.data.length}`);
  const session = sessions1.data[0];
  if (session.history.length !== 1) throw new Error(`expected 1 history entry, got ${session.history.length}`);
  if (!session.history[0].userMessage.includes('hello world')) throw new Error('history missing user message');
  if (session.history[0].agentResponse === undefined) throw new Error('history missing agent response field');
  if (session.status !== 'active') throw new Error(`expected active, got ${session.status}`);
  console.log('  session id:', session.id);
  console.log('  history entries:', session.history.length);
  console.log('  [PASS]');

  console.log('[7] second message - session history should be injected');
  const { body: msg2Body } = await api(`/api/projects/${pid}/messages`, 'POST', {
    content: '@echo second message',
  });
  const msg2Id = msg2Body.data.id;
  console.log('  msg2 id:', msg2Id);

  const agentMsg2 = await pollAgentDone(pid, 6000);
  if (!agentMsg2) throw new Error('timeout waiting for second agent response');
  console.log('  agent status:', agentMsg2.status);
  if (agentMsg2.status !== 'done') throw new Error(`expected done, got ${agentMsg2.status}`);
  console.log('  [PASS] agent responded');

  await new Promise((r) => setTimeout(r, 500));
  const { body: sessions2 } = await api(`/api/projects/${pid}/sessions`);
  if (sessions2.data.length !== 1) throw new Error(`expected 1 session, got ${sessions2.data.length}`);
  if (sessions2.data[0].history.length !== 2) throw new Error(`expected 2 history entries, got ${sessions2.data[0].history.length}`);
  console.log('  history entries after 2nd msg:', sessions2.data[0].history.length);
  console.log('  [PASS] session grew to 2 entries');

  console.log('[8] DELETE specific session');
  const sid = sessions2.data[0].id;
  const { body: cleared } = await api(`/api/projects/${pid}/sessions/${sid}`, 'DELETE');
  if (cleared.data.status !== 'cleared') throw new Error(`expected cleared, got ${cleared.data.status}`);
  if (cleared.data.history.length !== 0) throw new Error(`expected 0 history after clear, got ${cleared.data.history.length}`);
  console.log('  session status:', cleared.data.status);
  console.log('  history length:', cleared.data.history.length);
  console.log('  [PASS]');

  console.log('[9] GET sessions - session still present but cleared');
  const { body: sessions3 } = await api(`/api/projects/${pid}/sessions`);
  if (sessions3.data.length !== 1) throw new Error(`expected 1 session, got ${sessions3.data.length}`);
  if (sessions3.data[0].history.length !== 0) throw new Error(`expected 0 history, got ${sessions3.data[0].history.length}`);
  console.log('  [PASS]');

  console.log('[10] DELETE all sessions');
  const { body: clearAll } = await api(`/api/projects/${pid}/sessions`, 'DELETE');
  if (clearAll.data.cleared !== 1) throw new Error(`expected 1 cleared, got ${clearAll.data.cleared}`);
  console.log('  cleared:', clearAll.data.cleared);
  console.log('  [PASS]');

  console.log('[11] DELETE nonexistent session returns 404');
  const r404 = await fetch(`${BASE}/api/projects/${pid}/sessions/nonexistent`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (r404.status !== 404) throw new Error(`expected 404, got ${r404.status}`);
  console.log('  [PASS]');

  console.log('\n[ALL PASS] sessions E2E test passed');
}

main().catch((err) => {
  console.error('\n[FAIL]', err.message);
  process.exit(1);
});
