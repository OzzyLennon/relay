const BASE = 'http://localhost:4000';
let token = '';

async function auth() {
  const username = 'mcp_health_test_' + Date.now();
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
  token = (await res.json()).data.token;
}

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  ✓ ${msg}`); }
  else { failed++; console.log(`  ✗ ${msg}`); }
}

async function api(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, body: json };
}

console.log('═══════════════════════════════════════════════════════');
console.log('  MCP Health Check + Pool 端点测试');
console.log('═══════════════════════════════════════════════════════');

console.log('\n[0] Auth 校验');
const noAuth = await api('GET', '/api/mcp/health');
assert(noAuth.status === 401, 'GET /api/mcp/health 无 token → 401');

await auth();
console.log('  ✓ 已注册并登录');

console.log('\n[1] 0 session 时的 health 端点');
const empty = await api('GET', '/api/mcp/health');
assert(empty.status === 200, `GET /api/mcp/health → 200 (实际 ${empty.status})`);
const data = empty.body?.data;
assert(data && typeof data === 'object', 'data 字段存在');
assert(data?.stats && typeof data.stats === 'object', 'stats 字段存在');
assert(data?.stats?.total === 0, `stats.total = 0 (实际 ${data?.stats?.total})`);
assert(data?.stats?.ready === 0, 'stats.ready = 0');
assert(data?.stats?.starting === 0, 'stats.starting = 0');
assert(data?.stats?.unhealthy === 0, 'stats.unhealthy = 0');
assert(data?.stats?.dead === 0, 'stats.dead = 0');
assert(Array.isArray(data?.sessions), 'sessions 是数组');
assert(data?.sessions?.length === 0, 'sessions.length = 0');
assert(typeof data?.timestamp === 'number', 'timestamp 是数字');
assert(data?.ping === null || data?.ping === undefined, '未传 fresh=1 时 ping 为 null');

console.log('\n[2] fresh=1 触发主动 ping');
const fresh = await api('GET', '/api/mcp/health?fresh=1');
assert(fresh.status === 200, 'GET /api/mcp/health?fresh=1 → 200');
const fping = fresh.body?.data?.ping;
assert(fping && typeof fping === 'object', 'ping 字段存在');
assert(typeof fping?.healthy === 'number', 'ping.healthy 是数字');
assert(typeof fping?.failed === 'number', 'ping.failed 是数字');
assert(Array.isArray(fping?.results), 'ping.results 是数组');
assert(fping?.healthy === 0 && fping?.failed === 0, '0 session 时 healthy=0, failed=0');

console.log('\n[3] POST /api/mcp/health/ping 手动触发');
const manual = await api('POST', '/api/mcp/health/ping');
assert(manual.status === 200, 'POST /api/mcp/health/ping → 200');
assert(manual.body?.data?.healthy === 0, '0 session 时 healthy=0');

console.log('\n[4] agentId 过滤参数');
const filtered = await api('GET', '/api/mcp/health?agentId=any-agent-id');
assert(filtered.status === 200, 'GET /api/mcp/health?agentId=xxx → 200');
assert(filtered.body?.data?.sessions?.length === 0, '过滤不存在的 agent → 空数组');

console.log('\n═══════════════════════════════════════════════════════');
console.log(`  ${failed === 0 ? '✅' : '❌'} ${passed} 通过 / ${failed} 失败`);
console.log('═══════════════════════════════════════════════════════');

if (failed > 0) process.exit(1);
