// 直接测试 PATCH 是否正确保存 timeout/max_retries
import { initDb } from '../dist/db.js';
import { projectsRepo } from '../dist/projects/projects.repo.js';
import { agentsRepo } from '../dist/agents/agents.repo.js';
import { messagesRepo } from '../dist/messages/messages.repo.js';

await initDb();

const now = Date.now();
const proj = projectsRepo.create({ name: 'PATCH-TEST-' + now });
console.log('创建后:', JSON.stringify({
  timeoutSeconds: proj.timeoutSeconds,
  maxRetries: proj.maxRetries,
  contextBudget: proj.contextBudget,
}));

const updated = projectsRepo.update(proj.id, {
  timeoutSeconds: 5,
  maxRetries: 3,
  contextBudget: 8000,
});
console.log('PATCH后:', JSON.stringify({
  timeoutSeconds: updated?.timeoutSeconds,
  maxRetries: updated?.maxRetries,
  contextBudget: updated?.contextBudget,
}));

const fromDb = projectsRepo.get(proj.id);
console.log('从DB读:', JSON.stringify({
  timeoutSeconds: fromDb?.timeoutSeconds,
  maxRetries: fromDb?.maxRetries,
  contextBudget: fromDb?.contextBudget,
}));

const pass = fromDb?.timeoutSeconds === 5 && fromDb?.maxRetries === 3;
console.log(pass ? '\n✅ PATCH 验证通过' : '\n❌ PATCH 验证失败');
if (!pass) process.exit(1);
