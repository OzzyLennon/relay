import { setTimeout as sleep } from 'node:timers/promises';

const BASE = 'http://localhost:4000';

let token = '';
async function auth() {
  const username = 'debug_' + Date.now();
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

  console.log('[1] create project');
  const proj = await api('/api/projects', 'POST', { name: 'DEBUG-' + Date.now() });
  const pid = proj.body.data.id;

  console.log('[2] add echo agent');
  const agent = await api(`/api/projects/${pid}/agents`, 'POST', {
    name: 'echo',
    kind: 'shell',
    type: 'general',
    command: process.platform === 'win32' ? 'cmd' : 'echo',
    argsTemplate: process.platform === 'win32' ? ['/c', 'echo {prompt}'] : ['{prompt}'],
  });
  const aid = agent.body.data.id;

  console.log('[3] create goal with echo agent (2 rounds)');
  const goal = await api(`/api/projects/${pid}/goals`, 'POST', {
    agentId: aid,
    title: 'Debug test',
    description: 'simple test',
    maxRounds: 2,
  });
  const gid = goal.body.data.id;

  console.log('[4] start goal');
  await api(`/api/projects/${pid}/goals/${gid}/start`, 'POST');
  console.log('   started, waiting 6s...');
  await sleep(6000);

  const g = await api(`/api/projects/${pid}/goals/${gid}`);
  console.log('\ngoal state:');
  console.log('  status:', g.body.data.status);
  console.log('  currentRound:', g.body.data.currentRound);
  console.log('  subtasks:', JSON.stringify(g.body.data.subtasks));
  console.log('  progressReport:', g.body.data.progressReport?.slice(0, 200));

  const messages = await api(`/api/projects/${pid}/messages`);
  const goalMsgs = messages.body.data.filter((m) => m.sender === 'goal');
  console.log(`\ngoal messages: ${goalMsgs.length}`);
  for (const m of goalMsgs) {
    console.log(`\n--- msg ${m.id} (${m.content.length} chars, status=${m.status}) ---`);
    console.log(m.content);
    console.log('--- end ---');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
