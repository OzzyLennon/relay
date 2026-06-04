// 诊断 DB 状态
import { initDb } from '../dist/db.js';
import { projectsRepo } from '../dist/projects/projects.repo.js';
import { agentsRepo } from '../dist/agents/agents.repo.js';
import { messagesRepo } from '../dist/messages/messages.repo.js';

await initDb();

const projects = projectsRepo.list();
console.log('\n=== 最新 5 个项目 ===');
for (const p of projects.slice(0, 5)) {
  const agents = agentsRepo.listByProject(p.id);
  const msgs = messagesRepo.listByProject(p.id, 20);
  const userMsgs = msgs.filter((m) => m.sender === 'user');
  const agentMsgs = msgs.filter((m) => m.sender !== 'user');
  console.log('\n--- 项目:', p.id, '|', p.name, '---');
  console.log('  设置: timeout=' + p.timeoutSeconds + 's, retries=' + p.maxRetries + ', summarize=' + p.summarizeTrigger);
  console.log('  Agents:', agents.map((a) => a.name).join(', ') || '(无)');
  console.log('  User 消息:', userMsgs.length, ', Agent 消息:', agentMsgs.length);
  for (const m of userMsgs.slice(-3)) {
    console.log('    [user] ' + m.content.slice(0, 80));
  }
  for (const m of agentMsgs.slice(-3)) {
    const preview = m.content.slice(0, 80).replace(/\n/g, ' ');
    console.log('    [' + m.senderName + '] status=' + m.status + ' retry=' + m.retryCount + ' | ' + preview);
  }
}
