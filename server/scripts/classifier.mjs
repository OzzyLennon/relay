// task classifier unit tests
import assert from 'node:assert/strict';
import { classifyTask, recommendAgents } from '../dist/bridge/task-classifier.js';

function is(expected, content) {
  const result = classifyTask(content);
  if (result.type !== expected) {
    throw new Error(`${JSON.stringify(content)} expected ${expected}, got ${result.type} (${result.reason})`);
  }
}

function none(content) {
  const result = classifyTask(content);
  if (result.type !== null) {
    throw new Error(`${JSON.stringify(content)} expected null, got ${result.type}`);
  }
}

function rec(expectedType, content, agents) {
  const result = recommendAgents(content, agents);
  const types = result.map((a) => a.type);
  if (!types.includes(expectedType)) {
    throw new Error(`recommendAgents(${JSON.stringify(content)}) expected ${expectedType}, got ${types.join(',') || 'none'}`);
  }
}

console.log('[1] coding patterns');
is('coding', 'read src/auth.ts');
is('coding', 'edit app.js');
is('coding', 'git commit -m "fix"');
is('coding', 'npm install');
is('coding', 'run npm build');
is('coding', 'run the tests');
is('coding', 'eslint fix');
is('coding', 'refactor this component');
is('coding', 'debug this api');
is('coding', 'check users.ts');
is('coding', 'git push origin main');
is('coding', 'pytest run');
console.log('  [PASS] all coding patterns detected');

console.log('\n[2] general patterns');
is('general', 'translate to english');
is('general', 'summarize this meeting');
is('general', 'write an email to my boss');
is('general', 'Plan for the week');
is('general', 'polish this text');
console.log('  [PASS] all general patterns detected');

console.log('\n[3] ambiguous');
none('hello');
none('how are you');
none('hi there');
none('greeting');
console.log('  [PASS] ambiguous returns null');

console.log('\n[4] recommendAgents filters by type');
{
  const agents = [
    { name: 'claude', type: 'coding' },
    { name: 'codex', type: 'coding' },
    { name: 'echo', type: 'general' },
  ];
  rec('coding', 'read src/index.ts', agents);
  rec('general', 'translate to chinese', agents);
  const noneRec = recommendAgents('hello', agents);
  if (noneRec.length > 0) throw new Error('no recommendations for ambiguous');
  console.log('  [PASS] recommendAgents filters by type');
}

console.log('\n[5] coding signal beats general signal');
{
  const result = classifyTask('translate this code and fix the bug');
  if (result.type !== 'coding') {
    throw new Error(`"translate this code and fix the bug" expected coding, got ${result.type}`);
  }
  console.log('  [PASS] coding beats general');
}

console.log('\n[PASS] all classifier tests passed');
