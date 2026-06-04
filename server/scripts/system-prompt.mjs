// 系统提示相关端到端测试：
// 1) 单元：buildContextPrompt 把 systemPrompt 拼到顶部
// 2) 集成：create + PATCH agents 的 systemPrompt，DB 读回一致
import assert from 'node:assert/strict';
import { buildContextPrompt } from '../dist/bridge/agent-runner.js';
import { initDb } from '../dist/db.js';
import { projectsRepo } from '../dist/projects/projects.repo.js';
import { agentsRepo } from '../dist/agents/agents.repo.js';

const ANON = 'anonymous';

console.log('[1] 单元: buildContextPrompt 带 system prompt');
{
  const out = buildContextPrompt(
    'MyProj',
    ['[alice]: 早', '[bob]: 跑起来'],
    '现在帮我改一行',
    '你是一个严谨的工程师，先给结论再给推理。',
  );
  assert(out.startsWith('[系统提示 / system prompt]'), '开头应该是 system prompt 块');
  assert(out.includes('你是一个严谨的工程师'), '应该包含 system prompt 文本');
  assert(out.includes('[alice]: 早'), '应该包含 history');
  assert(out.includes('MyProj'), '应该包含项目名');
  assert(out.trimEnd().endsWith('现在帮我改一行'), '应该以用户消息结尾');
  console.log('  ✅ system prompt 在顶部、history 在中间、user msg 在末尾');
}

console.log('\n[2] 单元: 没传 system prompt 时不出现系统块');
{
  const out = buildContextPrompt('P', ['h1'], 'msg', null);
  assert(!out.includes('[系统提示'), '不该有系统块');
  assert(out.includes('h1'), '应该有 history');
  assert(out.trimEnd().endsWith('msg'), '应该以用户消息结尾');
  console.log('  ✅ 没 system prompt 时输出无系统块');
}

console.log('\n[3] 单元: 空字符串 system prompt 视为无');
{
  const out = buildContextPrompt('P', [], 'msg', '   \n  ');
  assert(!out.includes('[系统提示'), '空白字符串不该出系统块');
  assert(out === 'msg', '无 history + 空 system prompt 应该就是用户消息');
  console.log('  ✅ 空白 system prompt 被忽略');
}

console.log('\n[4] 集成: create agent with systemPrompt');
await initDb();
{
  const proj = projectsRepo.create({ name: 'SYS-PROMPT-TEST-' + Date.now() }, ANON);
  const a = agentsRepo.create({
    projectId: proj.id,
    userId: ANON,
    name: 'echo',
    kind: 'shell',
    command: 'cmd',
    argsTemplate: ['/c', 'echo {prompt}'],
    systemPrompt: '你只回短句，不啰嗦。',
  });
  assert(a.systemPrompt === '你只回短句，不啰嗦。', 'create 应该返回 systemPrompt');
  console.log('  ✅ create 返回 systemPrompt =', JSON.stringify(a.systemPrompt));

  const fromDb = agentsRepo.get(a.id);
  assert(fromDb?.systemPrompt === '你只回短句，不啰嗦。', '从 DB 读回应该一致');
  console.log('  ✅ 从 DB 读回一致');

  const updated = agentsRepo.update(a.id, { systemPrompt: '改成只回 emoji' });
  assert(updated?.systemPrompt === '改成只回 emoji', 'update 应该修改 systemPrompt');
  const fromDb2 = agentsRepo.get(a.id);
  assert(fromDb2?.systemPrompt === '改成只回 emoji', '改完从 DB 读回应该一致');
  console.log('  ✅ update 改 systemPrompt 成功');

  const cleared = agentsRepo.update(a.id, { systemPrompt: null });
  assert(cleared?.systemPrompt === null, '应该允许把 systemPrompt 置为 null');
  console.log('  ✅ 允许把 systemPrompt 清空');
}

console.log('\n[5] 集成: listByProject 应该带 systemPrompt 字段');
{
  const proj = projectsRepo.create({ name: 'LIST-TEST-' + Date.now() }, ANON);
  agentsRepo.create({
    projectId: proj.id, userId: ANON, name: 'a1', kind: 'shell', command: 'cmd', argsTemplate: ['/c', 'echo x'],
    systemPrompt: '角色A',
  });
  agentsRepo.create({
    projectId: proj.id, userId: ANON, name: 'a2', kind: 'shell', command: 'cmd', argsTemplate: ['/c', 'echo x'],
  });
  const list = agentsRepo.listByProject(proj.id);
  assert(list.length === 2, '应该有 2 个 agent');
  const a1 = list.find((a) => a.name === 'a1');
  const a2 = list.find((a) => a.name === 'a2');
  assert(a1?.systemPrompt === '角色A', 'a1 的 systemPrompt 应该正确');
  assert(a2?.systemPrompt === null, 'a2 没设的应该是 null');
  console.log('  ✅ list 返回 systemPrompt 字段正确');
}

console.log('\n✅ 全部 system prompt 测试通过');
