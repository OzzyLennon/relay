import initSqlJs from 'sql.js';
import { readFileSync } from 'node:fs';

const SQL = await initSqlJs();
const db = new SQL.Database(readFileSync('data/hub.db'));

const projects = db.exec('SELECT id, name, timeout_seconds, max_retries, user_id FROM projects');
console.log('PROJECTS:');
for (const r of projects[0]?.values ?? []) console.log(' ', r);

const agents = db.exec(`
  SELECT a.id, a.name, a.kind, a.command, a.args_template, a.cwd, a.project_id, p.name as project_name
  FROM agents a LEFT JOIN projects p ON p.id = a.project_id
`);
console.log('\nAGENTS:');
for (const r of agents[0]?.values ?? []) console.log(' ', r);

const msgLimit = 15;
const msgs = db.exec(`
  SELECT m.id, m.project_id, m.sender, m.sender_name, m.status, m.retries, length(m.content) as len, substr(m.content, 1, 80) as preview, m.parent_id, m.created_at
  FROM messages m
  ORDER BY m.created_at DESC
  LIMIT ${msgLimit}
`);
console.log(`\nMESSAGES (latest ${msgLimit}):`);
for (const r of msgs[0]?.values ?? []) console.log(' ', r);
