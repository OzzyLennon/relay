const BASE = 'http://localhost:4000';

let token = '';

async function auth() {
  const username = 'sunit_' + Date.now();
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
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text}`);
  return { status: res.status, body: json };
}

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.log(`  [FAIL] ${name}: ${err.message}`);
    failed++;
  }
}

async function pollHistory(projectId, expectedLen, maxMs = 8000) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    const { body } = await api(`/api/projects/${projectId}/sessions`);
    const s = body.data[0];
    if (s && s.history.length >= expectedLen) return s;
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

async function main() {
  await auth();
  console.log('\n[session-manager API tests]');

  const { body: health } = await api('/health');
  test('health check', () => {
    if (health.status !== 'ok') throw new Error('not ok');
  });

  const { body: projBody } = await api('/api/projects', 'POST', { name: 'sess-' + Date.now() });
  const pid = projBody.data.id;

  const { body: agentBody } = await api(`/api/projects/${pid}/agents`, 'POST', {
    name: 'tester',
    kind: 'shell',
    type: 'general',
    command: 'cmd.exe',
    argsTemplate: ['/c', 'echo reply'],
  });
  const aid = agentBody.data.id;
  console.log('  project:', pid, '| agent:', aid);

  const { body: sessions0 } = await api(`/api/projects/${pid}/sessions`);
  test('GET sessions initially empty', () => {
    if (sessions0.data.length !== 0) throw new Error(`expected 0, got ${sessions0.data.length}`);
  });

  await api(`/api/projects/${pid}/messages`, 'POST', { content: '@tester hello' });
  const s1 = await pollHistory(pid, 1, 8000);
  test('session created after first message', () => {
    if (!s1) throw new Error('timeout: session not created');
    if (s1.history.length !== 1) throw new Error(`expected 1, got ${s1.history.length}`);
  });
  const sid = s1.id;

  test('history has userMessage field', () => {
    if (!('userMessage' in s1.history[0])) throw new Error('no userMessage field');
  });
  test('history has agentResponse field (may be empty string)', () => {
    if (!('agentResponse' in s1.history[0])) throw new Error('no agentResponse field');
  });
  test('session is active', () => {
    if (s1.status !== 'active') throw new Error(`expected active, got ${s1.status}`);
  });

  await api(`/api/projects/${pid}/messages`, 'POST', { content: '@tester second message' });
  const s2 = await pollHistory(pid, 2, 8000);
  test('history grows to 2 after second message', () => {
    if (!s2) throw new Error('timeout: history did not grow to 2');
    if (s2.history.length !== 2) throw new Error(`expected 2, got ${s2.history.length}`);
  });

  const { body: cleared } = await api(`/api/projects/${pid}/sessions/${sid}`, 'DELETE');
  test('DELETE specific session clears history', () => {
    if (cleared.data.status !== 'cleared') throw new Error(`expected cleared, got ${cleared.data.status}`);
    if (cleared.data.history.length !== 0) throw new Error(`expected 0, got ${cleared.data.history.length}`);
  });

  const { body: clearAll } = await api(`/api/projects/${pid}/sessions`, 'DELETE');
  test('DELETE all sessions returns count', () => {
    if (clearAll.data.cleared === undefined) throw new Error('no cleared count');
  });

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('\n[FAIL]', err.message);
  process.exit(1);
});
