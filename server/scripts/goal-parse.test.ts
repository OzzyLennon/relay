import { parseGoalResponse, extractProgressSections } from '../src/goals/goal-loop.js';
import type { SessionExchange } from '../src/goals/goal-loop.js';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function assert(cond: boolean, msg: string) {
  if (cond) { passed++; }
  else { failed++; failures.push(msg); console.log(`  ✗ ${msg}`); }
}

function eq<T>(actual: T, expected: T, msg: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passed++; }
  else { failed++; failures.push(msg); console.log(`  ✗ ${msg}\n    expected: ${e}\n    actual:   ${a}`); }
}

console.log('═══════════════════════════════════════════════════════');
console.log('  Goal output parsing 边界测试');
console.log('═══════════════════════════════════════════════════════');

console.log('\n[1] parseGoalResponse 边界');
console.log('─────────────────────────────────────────────────────');

{
  const r = parseGoalResponse('');
  eq(r.subtasks, [], '[empty] subtasks = []');
  eq(r.progress, '', '[empty] progress = ""');
}

{
  const r = parseGoalResponse('### [PROGRESS]\n我在做分析。\n下一步继续。');
  eq(r.subtasks, [], '[no closing PROGRESS tag, no subtasks] subtasks = []');
  assert(r.progress.length > 0, '[no closing tag] progress 走 fallback (非空)');
  assert(
    r.progress.includes('### [PROGRESS]'),
    '[no closing tag] fallback = 原文 (含 ### [PROGRESS] 头, 因为无 --- 不截断)',
  );
}

{
  const input = '### [PROGRESS]\n分析完毕\n[/PROGRESS]\n\n### [SUBTASKS]\n- [x] 完成 A\n- [ ] 完成 B\n- [x] 完成 C';
  const r = parseGoalResponse(input);
  eq(r.subtasks.length, 3, '[standard] 3 subtasks');
  eq(r.subtasks[0].description, '完成 A', '[standard] 第 1 个 description');
  eq(r.subtasks[0].status, 'done', '[standard] 第 1 个 [x] = done');
  eq(r.subtasks[1].status, 'pending', '[standard] 第 2 个 [ ] = pending');
  eq(r.subtasks[2].status, 'done', '[standard] 第 3 个 [x] = done');
  assert(r.subtasks[0].completedAt !== undefined, '[standard] done 有 completedAt');
  assert(r.subtasks[1].completedAt === undefined, '[standard] pending 无 completedAt');
  eq(r.progress, '分析完毕', '[standard] progress = "分析完毕"');
}

{
  const input = '### [PROGRESS]\nstar test\n[/PROGRESS]\n\n### [SUBTASKS]\n* [X] star format\n* [ ] star pending';
  const r = parseGoalResponse(input);
  eq(r.subtasks.length, 2, '[star + X uppercase] 2 subtasks');
  eq(r.subtasks[0].status, 'done', '[star + X] 解析为 done (大小写不敏感)');
  eq(r.subtasks[0].description, 'star format', '[star] description 正确');
}

{
  const r = parseGoalResponse('   - [x]   前导空格  ');
  eq(r.subtasks.length, 1, '[leading whitespace] 1 subtask');
  eq(r.subtasks[0].description, '前导空格', '[leading whitespace] description trimmed');
}

{
  const r = parseGoalResponse('### [PROGRESS]\nfirst\n[/PROGRESS]\n\n[PROGRESS]second[/PROGRESS]');
  eq(r.progress, 'first', '[multiple PROGRESS with closing tags] 只取第一个 (regex 非贪婪)');
  eq(r.subtasks, [], '[multiple PROGRESS] subtasks = []');
}

{
  const r = parseGoalResponse('前缀\n[PROGRESS]真 progress[/PROGRESS]\n中间\n[PROGRESS]假 progress[/PROGRESS]\n后缀');
  eq(r.progress, '真 progress', '[two PROGRESS with content] 只取第一个');
  eq(r.subtasks.length, 0, '[two PROGRESS no subtasks] subtasks = []');
}

{
  const r = parseGoalResponse('only text, no tags at all');
  eq(r.subtasks, [], '[no tags, no separator] subtasks = []');
  eq(r.progress, 'only text, no tags at all', '[no tags, no separator] progress = 原文');
}

{
  const r = parseGoalResponse('only text, no tags, ' + 'x'.repeat(500));
  eq(r.subtasks, [], '[no tags, no ---, long] subtasks = []');
  assert(r.progress.length === 300, '[no tags, no ---, long] progress 截断 300 字符');
}

{
  const r = parseGoalResponse('before --- middle --- after');
  eq(r.progress, 'before', '[no PROGRESS, with ---] progress = --- 之前');
  eq(r.subtasks, [], '[no PROGRESS, with ---] subtasks = []');
}

{
  const r = parseGoalResponse('   - [ ] 整行多空格   \n\t- [x]\ttab 后描述');
  eq(r.subtasks.length, 2, '[whitespace variants] 2 subtasks');
  eq(r.subtasks[0].description, '整行多空格', '[whitespace variants] description 1');
  eq(r.subtasks[1].description, 'tab 后描述', '[whitespace variants] description 2');
  eq(r.subtasks[1].status, 'done', '[whitespace variants] tab 后 [x] = done');
}

{
  const longContent = '工作内容' + 'x'.repeat(1000);
  const r = parseGoalResponse(`### [PROGRESS]\n${longContent}\n[/PROGRESS]`);
  eq(r.progress.length, longContent.length, '[long PROGRESS] 完整保留');
  assert(r.progress.startsWith('工作内容'), '[long PROGRESS] 起始正确');
  assert(r.progress.endsWith('x'), '[long PROGRESS] 末尾正确');
}

{
  const r = parseGoalResponse('### [PROGRESS]\n含 --- 的 progress\n[/PROGRESS]');
  eq(r.progress, '含 --- 的 progress', '[PROGRESS with ---] 完整保留 (不走 fallback)');
}

{
  const r = parseGoalResponse('- [ ] 没有标签的子目标');
  eq(r.subtasks.length, 1, '[only subtasks, no PROGRESS] 1 subtask');
  eq(r.subtasks[0].description, '没有标签的子目标', '[only subtasks] description 正确');
  assert(r.progress.length > 0, '[only subtasks] progress 走 fallback (整段内容)');
  eq(r.progress, '- [ ] 没有标签的子目标', '[only subtasks] progress = 原文');
}

{
  const r = parseGoalResponse('### [SUBTASKS]\n- [x] A\n- [x] B\n### [PROGRESS]\n总结\n[/PROGRESS]');
  eq(r.subtasks.length, 2, '[SUBTASKS before PROGRESS] 2 subtasks');
  eq(r.progress, '总结', '[SUBTASKS before PROGRESS] progress 正确');
}

{
  const r = parseGoalResponse('inline - [x] mid-text');
  eq(r.subtasks.length, 0, '[mid-text, not start of line] 不匹配 (需要 ^ 锚点)');
}

{
  const r = parseGoalResponse('- [x] 描述里 [有方括号] 和 (圆括号)');
  eq(r.subtasks.length, 1, '[special chars in description] 1 subtask');
  eq(r.subtasks[0].description, '描述里 [有方括号] 和 (圆括号)', '[special chars] 完整保留');
}

{
  const r = parseGoalResponse('### [PROGRESS]\nfinal\n[/PROGRESS]');
  eq(r.progress, 'final', '[closing tag] progress = "final"');
}

{
  const r = parseGoalResponse('- [x]');
  eq(r.subtasks.length, 0, '[empty description] 不匹配 (.+ 要求至少 1 字符)');
}

{
  const r = parseGoalResponse('### [PROGRESS]\n本轮进度\n[/PROGRESS]\n\n### [SUBTASKS]\n- [x] 任务1\n\n### [WORK]\n修改了 src/foo.ts');
  eq(r.subtasks.length, 1, '[with [WORK] section] subtasks 正确');
  eq(r.progress, '本轮进度', '[with [WORK] section] progress 正确');
  assert(r.subtasks[0].description === '任务1', '[with [WORK] section] 任务 1 正确');
}

{
  const r = parseGoalResponse('### [PROGRESS]\n[/PROGRESS]');
  eq(r.progress, '', '[empty PROGRESS with closing] progress = ""');
  eq(r.subtasks, [], '[empty PROGRESS] subtasks = []');
}

{
  const r = parseGoalResponse('### [PROGRESS]\n');
  eq(r.subtasks, [], '[no closing tag empty content] subtasks = []');
  assert(r.progress.includes('### [PROGRESS]'), '[no closing tag] fallback 包含原文头');
}

{
  const r = parseGoalResponse('### [PROGRESS]\nprogress here\n[/PROGRESS]\n\n### [SUBTASKS]\n- [x]A\n- [x]B');
  eq(r.subtasks.length, 2, '[no space after [x]] 仍然匹配');
  eq(r.subtasks[0].description, 'A', '[no space after [x]] A');
  eq(r.subtasks[1].description, 'B', '[no space after [x]] B');
}

{
  const r = parseGoalResponse('### [PROGRESS]\n多行\nprogress\n内容\n[/PROGRESS]');
  eq(r.progress, '多行\nprogress\n内容', '[PROGRESS with newlines] 保留换行');
}

{
  const r = parseGoalResponse('### [PROGRESS][/PROGRESS]');
  eq(r.progress, '', '[inline empty PROGRESS] progress = ""');
}

console.log('\n[2] extractProgressSections 边界');
console.log('─────────────────────────────────────────────────────');

{
  const e: SessionExchange[] = [
    { userMessage: 'p1', agentResponse: '### [PROGRESS]\n第一轮做的事\n[/PROGRESS]\n### [SUBTASKS]\n- [x] a', timestamp: 1 },
    { userMessage: 'p2', agentResponse: '### [PROGRESS]\n第二轮做的事\n[/PROGRESS]\n### [SUBTASKS]\n- [x] b', timestamp: 2 },
    { userMessage: 'p3', agentResponse: '### [PROGRESS]\n第三轮做的事\n[/PROGRESS]\n### [SUBTASKS]\n- [x] c', timestamp: 3 },
  ];
  const s = extractProgressSections(e);
  assert(s.includes('第 1 轮'), '[3 exchanges] 包含 "第 1 轮"');
  assert(s.includes('第 2 轮'), '[3 exchanges] 包含 "第 2 轮"');
  assert(s.includes('第 3 轮'), '[3 exchanges] 包含 "第 3 轮"');
  assert(s.includes('第一轮做的事'), '[3 exchanges] 包含第一轮内容');
  assert(s.includes('第三轮做的事'), '[3 exchanges] 包含第三轮内容');
}

{
  const e: SessionExchange[] = [
    { userMessage: 'p1', agentResponse: 'no tags at all, just text', timestamp: 1 },
    { userMessage: 'p2', agentResponse: 'still no tags', timestamp: 2 },
  ];
  const s = extractProgressSections(e);
  assert(s.includes('第 1 轮'), '[no tags] 仍然生成 "第 1 轮"');
  assert(s.includes('第 2 轮'), '[no tags] 仍然生成 "第 2 轮"');
  assert(s.includes('no tags at all'), '[no tags] fallback 到前 200 字符');
  const lines = s.split('\n');
  eq(lines.length, 2, '[no tags] 2 行 (每轮一行)');
}

{
  const e: SessionExchange[] = [
    { userMessage: 'p1', agentResponse: '### [PROGRESS]\n唯一一轮\n[/PROGRESS]', timestamp: 1 },
  ];
  const s = extractProgressSections(e);
  eq(s, '第 1 轮：唯一一轮', '[single exchange] 单行输出');
}

{
  const e: SessionExchange[] = [];
  const s = extractProgressSections(e);
  eq(s, '', '[empty array] 空字符串');
}

{
  const e: SessionExchange[] = [
    { userMessage: 'p1', agentResponse: '### [PROGRESS]\n第一轮\n[/PROGRESS]', timestamp: 1 },
  ];
  const s = extractProgressSections(e);
  assert(s.startsWith('第 1 轮：'), '[with closing tag] 格式 "第 1 轮：..."');
}

console.log('\n═══════════════════════════════════════════════════════');
console.log(`  ${failed === 0 ? '✅' : '❌'} ${passed} 通过 / ${failed} 失败`);
if (failed > 0) {
  console.log('\n失败项:');
  failures.forEach((f) => console.log(`  - ${f}`));
}
console.log('═══════════════════════════════════════════════════════');

if (failed > 0) process.exit(1);
