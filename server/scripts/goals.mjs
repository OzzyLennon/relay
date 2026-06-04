import { setTimeout as sleep } from 'node:timers/promises';

const BASE = 'http://localhost:4000';

let token = '';

async function auth() {
  const username = 'goal_' + Date.now();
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
      Authorization: `Bearer ${token}`,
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
  const result = fn();
  const p = result?.then ? result : Promise.resolve(result);
  return p.then(
    () => { console.log(`  ✓ ${name}`); passed++; },
    (e) => { console.log(`  ✗ ${name}: ${e.message}`); failed++; },
  );
}

async function main() {
  await auth();
  console.log('\n[Goal Mode E2E Tests]');

  console.log('[1] create project');
  const proj = await api('/api/projects', 'POST', { name: 'GOAL-TEST-' + Date.now() });
  const pid = proj.body.data.id;
  console.log(`  pid: ${pid}`);

  console.log('[2] add echo agent');
  const agent = await api(`/api/projects/${pid}/agents`, 'POST', {
    name: 'echo-goal',
    kind: 'shell',
    type: 'general',
    command: process.platform === 'win32' ? 'cmd' : 'echo',
    argsTemplate: process.platform === 'win32' ? ['/c', '{prompt}'] : ['{prompt}'],
  });
  const aid = agent.body.data.id;
  console.log(`  agent id: ${aid}`);

  console.log('[3] GET goals (should be empty)');
  const emptyGoals = await api(`/api/projects/${pid}/goals`);
  test('goals list is empty', () => {
    if (emptyGoals.body.data.length !== 0) throw new Error(`expected 0, got ${emptyGoals.body.data.length}`);
  });

  console.log('[4] create goal');
  const goal = await api(`/api/projects/${pid}/goals`, 'POST', {
    agentId: aid,
    title: '测试 Goal 模式',
    description: '使用 echo agent 完成一个简单目标',
    maxRounds: 2,
  });
  const gid = goal.body.data.id;
  console.log(`  goal id: ${gid}`);
  test('goal status is pending', () => {
    if (goal.body.data.status !== 'pending') throw new Error(`expected pending, got ${goal.body.data.status}`);
  });

  console.log('[5] start goal');
  const started = await api(`/api/projects/${pid}/goals/${gid}/start`, 'POST');
  test('goal status is running after start', () => {
    if (started.body.data.status !== 'running') throw new Error(`expected running, got ${started.body.data.status}`);
  });
  test('currentRound is 0 after start', () => {
    if (started.body.data.currentRound !== 0) throw new Error(`expected 0, got ${started.body.data.currentRound}`);
  });

  console.log('[6] wait for goal loop to process rounds');
  await sleep(7000);

  const afterGoal = await api(`/api/projects/${pid}/goals/${gid}`);
  console.log(`  goal status: ${afterGoal.body.data.status}`);
  console.log(`  current round: ${afterGoal.body.data.currentRound}`);
  if (afterGoal.body.data.progressReport) {
    console.log(`  progress: ${afterGoal.body.data.progressReport.slice(0, 80)}`);
  }
  test('goal has made progress (currentRound >= 1)', () => {
    if (afterGoal.body.data.currentRound < 1) throw new Error(`expected >= 1, got ${afterGoal.body.data.currentRound}`);
  });

  console.log('[7] pause goal (may already be completed if maxRounds=2)');
  const after7 = await api(`/api/projects/${pid}/goals/${gid}`);
  if (after7.body.data.status === 'completed') {
    console.log('  ↳ goal already completed (maxRounds reached) - skip pause');
  } else {
    const paused = await api(`/api/projects/${pid}/goals/${gid}/pause`, 'POST');
    test('goal status is paused', () => {
      if (paused.body.data.status !== 'paused') throw new Error(`expected paused, got ${paused.body.data.status}`);
    });
  }

  console.log('[8] resume goal (may not apply if already completed)');
  const after8 = await api(`/api/projects/${pid}/goals/${gid}`);
  if (after8.body.data.status === 'completed') {
    console.log('  ↳ goal already completed - skip resume');
  } else {
    const resumed = await api(`/api/projects/${pid}/goals/${gid}/start`, 'POST');
    test('goal status is running after resume', () => {
      if (resumed.body.data.status !== 'running') throw new Error(`expected running, got ${resumed.body.data.status}`);
    });
  }

  console.log('[9] cancel goal');
  const cancelled = await api(`/api/projects/${pid}/goals/${gid}/cancel`, 'POST');
  test('goal status is cancelled', () => {
    if (cancelled.body.data.status !== 'cancelled') throw new Error(`expected cancelled, got ${cancelled.body.data.status}`);
  });

  console.log('[10] cannot start a cancelled goal');
  try {
    await api(`/api/projects/${pid}/goals/${gid}/start`, 'POST');
    console.log('  ✗ expected 409 but succeeded');
    failed++;
  } catch (e) {
    if (e.message.includes('409')) {
      console.log('  ✓ start cancelled goal returns 409');
      passed++;
    } else {
      throw e;
    }
  }

  console.log('[11] list goals shows the goal');
  const listGoals = await api(`/api/projects/${pid}/goals`);
  test('goals list has 1 goal', () => {
    if (listGoals.body.data.length !== 1) throw new Error(`expected 1, got ${listGoals.body.data.length}`);
  });

  console.log('[12] delete goal');
  const del = await api(`/api/projects/${pid}/goals/${gid}`, 'DELETE');
  test('delete returns 204', () => {
    if (del.status !== 204) throw new Error(`expected 204, got ${del.status}`);
  });

  console.log('[13] list goals after delete is empty');
  const emptyAfterDelete = await api(`/api/projects/${pid}/goals`);
  test('goals list is empty after delete', () => {
    if (emptyAfterDelete.body.data.length !== 0) throw new Error(`expected 0, got ${emptyAfterDelete.body.data.length}`);
  });

  await sleep(100);
  console.log(`\n[ALL PASS] ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
