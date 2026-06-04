// 上下文截断 e2e：跑通 settings PATCH + context-usage 端点。
// 截断逻辑用纯函数单测覆盖（scripts/test-context-window.mjs），
// 这里只验证「前端 → 后端 → DB → 读回来」这条链路完整。
import { setTimeout as sleep } from 'node:timers/promises';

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

const FILL = 'A'.repeat(400); // 每条约 100 tokens,6 条 = ~600 tokens

async function main() {
  await auth();
  console.log('[1] 建项目');
  const proj = (await jsonReq('/api/projects', {
    method: 'POST',
    body: JSON.stringify({ name: 'ctx-e2e-' + Date.now() }),
  })).data;
  console.log('  id =', proj.id);
  console.log('  defaults: budget =', proj.contextBudget, ', max =', proj.maxContextMessages);

  console.log('[2] PATCH settings 改 budget=128, max=3');
  const updated = (await jsonReq(`/api/projects/${proj.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ contextBudget: 128, maxContextMessages: 3 }),
  })).data;
  if (updated.contextBudget !== 128 || updated.maxContextMessages !== 3) {
    throw new Error('PATCH 没生效');
  }
  console.log('  ✓ 改后 budget =', updated.contextBudget, ', max =', updated.maxContextMessages);

  console.log('[3] 发 6 条长消息');
  for (let i = 0; i < 6; i++) {
    await jsonReq(`/api/projects/${proj.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        sender: 'user',
        senderName: `u${i}`,
        content: FILL,
      }),
    });
  }

  console.log('[4] 查 context-usage');
  const usage = (await jsonReq(`/api/projects/${proj.id}/context-usage`)).data;
  console.log('  ', usage);
  if (!usage.truncated) throw new Error('expected truncated=true');
  if (usage.omitted === 0) throw new Error('expected omitted > 0');
  if (usage.usedTokens > usage.budget) {
    throw new Error(`usedTokens ${usage.usedTokens} > budget ${usage.budget}`);
  }
  if (usage.kept > 3) {
    throw new Error(`kept ${usage.kept} > maxContextMessages 3`);
  }
  console.log('  ✓ 端点返回正确的截断统计');

  console.log('[5] 验证越界值被 schema 拒掉');
  let badStatus = 200;
  try {
    await jsonReq(`/api/projects/${proj.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ contextBudget: 50 }),
    });
  } catch (e) {
    const m = e.message;
    badStatus = parseInt(m.match(/ -> (\d+):/)?.[1] ?? '422', 10);
  }
  if (badStatus !== 422) {
    throw new Error(`expected 422 for budget=50, got ${badStatus}`);
  }
  console.log('  ✓ budget=50 被拒 (422)');

  console.log('\n✅ 上下文窗口 e2e 通过');
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
