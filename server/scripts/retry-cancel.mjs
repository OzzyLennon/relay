// retry + cancel + timeout e2e test
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = 'http://localhost:4000';
const isWin = process.platform === 'win32';

let token = '';

async function auth() {
  const username = 'retry_' + Date.now();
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

async function pollUntilFinal(projectId, userMessageId, { timeoutMs = 15000, intervalMs = 200 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const messages = (await jsonReq(`/api/projects/${projectId}/messages`)).data;
    const agentMsg = messages.find((m) => m.parentId === userMessageId);
    if (agentMsg && agentMsg.status !== 'streaming') {
      return agentMsg;
    }
    await sleep(intervalMs);
  }
  throw new Error(`polled ${timeoutMs}ms but agent never reached final state`);
}

async function setupProject({ name, timeoutSeconds, maxRetries } = {}) {
  const proj = (await jsonReq('/api/projects', {
    method: 'POST',
    body: JSON.stringify({ name: name + '-' + Date.now() }),
  })).data;
  if (timeoutSeconds !== undefined || maxRetries !== undefined) {
    await jsonReq(`/api/projects/${proj.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ timeoutSeconds, maxRetries }),
    });
  }
  return proj;
}

async function addAgent(projectId, { name, command, argsTemplate }) {
  return (await jsonReq(`/api/projects/${projectId}/agents`, {
    method: 'POST',
    body: JSON.stringify({ name, kind: 'shell', command, argsTemplate }),
  })).data;
}

async function sendMention(projectId, content) {
  return (await jsonReq(`/api/projects/${projectId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ sender: 'user', senderName: 'test', content }),
  })).data;
}

function slowCommand(seconds) {
  return isWin
    ? { command: 'powershell', argsTemplate: ['-NoProfile', '-Command', `Start-Sleep -Seconds ${seconds}`] }
    : { command: 'sleep', argsTemplate: [`${seconds}`] };
}

function failCommand() {
  return isWin
    ? { command: 'cmd', argsTemplate: ['/c', 'exit 1'] }
    : { command: 'sh', argsTemplate: ['-c', 'exit 1'] };
}

async function testCancel() {
  console.log('======== CANCEL: running agent, then cancel it ========');
  const proj = await setupProject({ name: 'CANCEL', timeoutSeconds: 30, maxRetries: 0 });
  const agent = await addAgent(proj.id, { name: 'slow', ...slowCommand(20) });
  const sent = await sendMention(proj.id, '@slow please do nothing');
  console.log('  pid=%s msg=%s', proj.id, sent.id);

  let agentMsgId = null;
  for (let i = 0; i < 50; i++) {
    const msgs = (await jsonReq(`/api/projects/${proj.id}/messages`)).data;
    const a = msgs.find((m) => m.parentId === sent.id);
    if (a && a.status === 'streaming') {
      agentMsgId = a.id;
      break;
    }
    await sleep(100);
  }
  if (!agentMsgId) throw new Error('agent msg never entered streaming state');
  console.log('  agent streaming, msgId=%s', agentMsgId);

  const cancel = await jsonReq(`/api/projects/${proj.id}/messages/${agentMsgId}`, { method: 'DELETE' });
  if (!cancel.data.cancelled) throw new Error(`cancel returned ${JSON.stringify(cancel.data)}`);
  console.log('  cancel returned cancelled=%s', cancel.data.cancelled);

  const after = await pollUntilFinal(proj.id, sent.id, { timeoutMs: 3000 });
  if (after.status !== 'cancelled') throw new Error(`expected status=cancelled, got ${after.status}`);
  if (!after.content.includes('[cancelled by user]')) throw new Error('content missing [cancelled by user] marker');
  console.log('  [PASS] status=%s has marker', after.status);
}

async function testTimeout() {
  console.log('\n======== TIMEOUT: 5s limit, agent runs 15s ========');
  const proj = await setupProject({ name: 'TIMEOUT', timeoutSeconds: 5, maxRetries: 0 });
  await addAgent(proj.id, { name: 'slow', ...slowCommand(15) });
  const sent = await sendMention(proj.id, '@slow too slow');
  console.log('  pid=%s msg=%s', proj.id, sent.id);

  const after = await pollUntilFinal(proj.id, sent.id, { timeoutMs: 12000 });
  if (after.status !== 'timeout') throw new Error(`expected status=timeout, got ${after.status}`);
  if (!after.content.includes('[timeout]')) throw new Error('content missing [timeout] marker');
  console.log('  [PASS] status=%s has marker', after.status);
}

async function testRetry() {
  console.log('\n======== RETRY: maxRetries=2, agent always exit 1 ========');
  const proj = await setupProject({ name: 'RETRY', timeoutSeconds: 10, maxRetries: 2 });
  await addAgent(proj.id, { name: 'broken', ...failCommand() });
  const sent = await sendMention(proj.id, '@broken try this');
  console.log('  pid=%s msg=%s', proj.id, sent.id);

  const after = await pollUntilFinal(proj.id, sent.id, { timeoutMs: 10000 });
  if (after.status !== 'error') throw new Error(`expected status=error, got ${after.status}`);
  if ((after.retryCount ?? 0) < 1) throw new Error(`expected retryCount>=1, got ${after.retryCount}`);
  if (!after.content.includes('max retries')) throw new Error('content missing max retries hint');
  console.log('  [PASS] status=%s retryCount=%s has marker', after.status, after.retryCount);
}

async function testCancelNonRunning() {
  console.log('\n======== CANCEL NON-RUNNING: should return not_running ========');
  const proj = await setupProject({ name: 'NOOP', timeoutSeconds: 30, maxRetries: 0 });
  const sent = await sendMention(proj.id, '@nothing nonexistent agent');
  await sleep(200);
  const cancel = await jsonReq(`/api/projects/${proj.id}/messages/${sent.id}`, { method: 'DELETE' });
  if (cancel.data.cancelled) throw new Error('should not be cancelled');
  if (cancel.data.reason !== 'not_running') throw new Error(`expected reason=not_running, got ${cancel.data.reason}`);
  console.log('  [PASS] reason=%s', cancel.data.reason);
}

async function main() {
  await auth();
  console.log('[0] health');
  const h = await jsonReq('/health');
  if (h.status !== 'ok') throw new Error('health not ok');

  await testCancel();
  await testTimeout();
  await testRetry();
  await testCancelNonRunning();

  console.log('\n[PASS] all retry/cancel/timeout tests passed');
}

main().catch((e) => {
  console.error('\n[FAIL]', e.message);
  process.exit(1);
});
