import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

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

async function pollMessages(projectId, maxWaitMs = 10000) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const { body } = await api(`/api/projects/${projectId}/messages`);
    const messages = body.data ?? [];
    const agentMsgs = messages.filter((m) => m.senderName === 'coder' && m.status !== 'streaming');
    if (agentMsgs.length > 0) return messages;
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

async function main() {
  await auth();
  console.log('[1] health');
  const { body: healthBody } = await api('/health');
  if (healthBody.status !== 'ok') throw new Error('health check failed');
  console.log('  [PASS]');

  console.log('[2] create project');
  const { body: projBody } = await api('/api/projects', 'POST', { name: 'proj-ctx-' + Date.now() });
  const pid = projBody.data.id;
  console.log('  pid:', pid);

  console.log('[3] create coding agent with cwd = server/src');
  const cwd = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');
  const { body: agentBody } = await api(`/api/projects/${pid}/agents`, 'POST', {
    name: 'coder',
    kind: 'shell',
    type: 'coding',
    command: 'cmd.exe',
    argsTemplate: ['/c', 'echo [AGENT OK]'],
    cwd,
  });
  const aid = agentBody.data.id;
  console.log('  agent id:', aid, '| type:', agentBody.data.type);
  if (agentBody.data.type !== 'coding') throw new Error('agent type should be coding');

  console.log('[4] send @coder message');
  const { body: msgBody } = await api(`/api/projects/${pid}/messages`, 'POST', {
    content: '@coder list files in the current directory',
  });
  const mid = msgBody.data.id;
  console.log('  user message id:', mid);

  console.log('[5] poll for agent response (max 10s)');
  const messages = await pollMessages(pid, 10000);
  if (!messages) throw new Error('timeout waiting for agent response');

  const agentMsg = messages.find((m) => m.senderName === 'coder');
  if (!agentMsg) throw new Error('no coder response found');

  console.log('  agent status:', agentMsg.status);
  console.log('  content:', agentMsg.content?.trim());

  if (agentMsg.status !== 'done') throw new Error(`expected done, got ${agentMsg.status}`);
  if (!agentMsg.content?.includes('[AGENT OK]')) throw new Error('agent output missing [AGENT OK] marker');

  console.log('  [PASS] coding agent dispatched and responded');

  console.log('\n[ALL PASS] project context E2E test passed');
}

main().catch((err) => {
  console.error('\n[FAIL]', err.message);
  process.exit(1);
});
