import { setTimeout as sleep } from 'node:timers/promises';

const BASE = 'http://localhost:4000';
let token = '';

async function auth() {
  const username = 'skills_test_' + Date.now();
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
  return { status: res.status, body: json, text };
}

console.log('═══════════════════════════════════════════════════════');
console.log('  Skills CRUD + project/global 区分测试');
console.log('═══════════════════════════════════════════════════════');

await auth();

const projects = [];
for (let i = 0; i < 2; i++) {
  const r = await api('POST', '/api/projects', { name: `skills-test-${i}` });
  assert(r.status === 201 && r.body?.data?.id, `创建测试项目 ${i} (id=${r.body?.data?.id})`);
  projects.push(r.body.data.id);
}
const [projectA, projectB] = projects;

console.log('\n─────────────────────────────────────────────────────');
console.log('  [1] 内置 skill 列表与 is_builtin 标记');
console.log('─────────────────────────────────────────────────────');

const allSkills = (await api('GET', '/api/skills')).body?.data ?? [];
assert(allSkills.length >= 6, `GET /api/skills 返回 ${allSkills.length} 个 skill (期望 ≥6 个内置)`);
const builtinCount = allSkills.filter((s) => s.isBuiltin === true).length;
assert(builtinCount >= 6, `其中 ${builtinCount} 个标记为 isBuiltin=true`);
const builtinName = allSkills.find((s) => s.isBuiltin)?.name;
const builtinId = allSkills.find((s) => s.isBuiltin)?.id;
console.log(`  示例内置 skill: ${builtinName} (id=${builtinId})`);

console.log('\n─────────────────────────────────────────────────────');
console.log('  [2] 项目可见 skill = 项目私有 + 全局');
console.log('─────────────────────────────────────────────────────');

const beforeA = (await api('GET', `/api/skills?projectId=${projectA}`)).body?.data ?? [];
assert(beforeA.length === allSkills.length,
  `项目 A 可见 ${beforeA.length} 个 = 全局 ${allSkills.length} 个（无项目私有）`);

console.log('\n─────────────────────────────────────────────────────');
console.log('  [3] POST 创建项目私有 skill');
console.log('─────────────────────────────────────────────────────');

const createRes = await api('POST', '/api/skills', {
  projectId: projectA,
  name: 'project-a-reviewer',
  description: 'A 项目专用审查器',
  category: 'coding',
  systemPrompt: '你只审查 A 项目的 TypeScript 代码。',
  argsTemplate: ['-p', '{prompt}'],
  icon: '🎯',
  createdBy: 'test-user-a',
});
assert(createRes.status === 201, `POST 返回 201 (实际 ${createRes.status})`);
const created = createRes.body?.data;
assert(created?.id && created?.isBuiltin === false, '新建 skill 标记 isBuiltin=false');
assert(created?.projectId === projectA, `projectId 正确 (${created?.projectId})`);
assert(created?.createdBy === 'test-user-a', 'createdBy 正确');
const projectSkillId = created.id;

console.log('\n─────────────────────────────────────────────────────');
console.log('  [4] 项目隔离：A 看得到 A 的，B 看不到');
console.log('─────────────────────────────────────────────────────');

const afterA = (await api('GET', `/api/skills?projectId=${projectA}`)).body?.data ?? [];
const afterB = (await api('GET', `/api/skills?projectId=${projectB}`)).body?.data ?? [];
const aHasOwn = afterA.some((s) => s.id === projectSkillId);
const bHasOwn = afterB.some((s) => s.id === projectSkillId);
assert(aHasOwn, '项目 A 列表包含自己的 skill');
assert(!bHasOwn, '项目 B 列表不包含 A 的 skill（隔离）');
assert(afterA.length === allSkills.length + 1, `A 总数 = ${allSkills.length} 全局 + 1 私有`);
assert(afterB.length === allSkills.length, `B 总数 = ${allSkills.length} 全局（无私有）`);

console.log('\n─────────────────────────────────────────────────────');
console.log('  [5] PUT 更新项目 skill');
console.log('─────────────────────────────────────────────────────');

const updateRes = await api('PUT', `/api/skills/${projectSkillId}`, {
  description: 'A 项目专用审查器 (已更新)',
  icon: '✅',
});
assert(updateRes.status === 200, `PUT 返回 200 (实际 ${updateRes.status})`);
const updated = updateRes.body?.data;
assert(updated?.description === 'A 项目专用审查器 (已更新)', 'description 已更新');
assert(updated?.icon === '✅', 'icon 已更新');
assert(updated?.updatedAt > updated?.createdAt, 'updatedAt > createdAt');
assert(updated?.name === 'project-a-reviewer', '未修改字段保留');

console.log('\n─────────────────────────────────────────────────────');
console.log('  [6] 内置 skill 不可编辑/删除（403）');
console.log('─────────────────────────────────────────────────────');

const builtinPut = await api('PUT', `/api/skills/${builtinId}`, { description: '试图改内置' });
assert(builtinPut.status === 403, `PUT 内置返回 403 (实际 ${builtinPut.status})`);
assert(builtinPut.body?.error?.includes('built-in'), '错误信息提到 built-in');

const builtinDel = await api('DELETE', `/api/skills/${builtinId}`);
assert(builtinDel.status === 403, `DELETE 内置返回 403 (实际 ${builtinDel.status})`);

const builtinAfter = await api('GET', `/api/skills/${builtinId}`);
assert(builtinAfter.status === 200, '内置 skill 仍然可读');

console.log('\n─────────────────────────────────────────────────────');
console.log('  [7] 唯一性约束：同名 skill 返回 409');
console.log('─────────────────────────────────────────────────────');

const dupRes = await api('POST', '/api/skills', {
  projectId: projectB,
  name: 'project-a-reviewer',
  description: '重名',
  systemPrompt: 'x',
});
assert(dupRes.status === 409, `重复名返回 409 (实际 ${dupRes.status})`);

const dupBuiltin = await api('POST', '/api/skills', {
  projectId: projectB,
  name: builtinName,
  description: '试图覆盖内置',
  systemPrompt: 'x',
});
assert(dupBuiltin.status === 409, `与内置同名返回 409 (实际 ${dupBuiltin.status})`);

console.log('\n─────────────────────────────────────────────────────');
console.log('  [8] 必填字段校验');
console.log('─────────────────────────────────────────────────────');

const noProject = await api('POST', '/api/skills', { name: 'x', systemPrompt: 'y' });
assert(noProject.status === 400, '缺 projectId 返回 400');
const noName = await api('POST', '/api/skills', { projectId: projectA, systemPrompt: 'y' });
assert(noName.status === 400, '缺 name 返回 400');
const noPrompt = await api('POST', '/api/skills', { projectId: projectA, name: 'x' });
assert(noPrompt.status === 400, '缺 systemPrompt 返回 400');

console.log('\n─────────────────────────────────────────────────────');
console.log('  [9] DELETE 项目 skill 后清理');
console.log('─────────────────────────────────────────────────────');

const delRes = await api('DELETE', `/api/skills/${projectSkillId}`);
assert(delRes.status === 204, `DELETE 返回 204 (实际 ${delRes.status})`);

const get404 = await api('GET', `/api/skills/${projectSkillId}`);
assert(get404.status === 404, '已删除 skill 返回 404');

const afterDelA = (await api('GET', `/api/skills?projectId=${projectA}`)).body?.data ?? [];
assert(!afterDelA.some((s) => s.id === projectSkillId), '删除后 A 列表不再包含该 skill');

console.log('\n═══════════════════════════════════════════════════════');
console.log(`  ${failed === 0 ? '✅' : '❌'} ${passed} 通过 / ${failed} 失败`);
console.log('═══════════════════════════════════════════════════════');

for (const pid of projects) {
  await api('DELETE', `/api/projects/${pid}`).catch(() => {});
}

if (failed > 0) process.exit(1);
