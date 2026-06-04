import initSqlJs from 'sql.js';
import { readFileSync } from 'node:fs';

const SQL = await initSqlJs();
const db = new SQL.Database(readFileSync('data/hub.db'));

console.log('=== watch-flow project (G-yGgNsONT6m) ===');
const p = db.exec(`SELECT id, name, timeout_seconds, max_retries, user_id FROM projects WHERE id = 'G-yGgNsONT6m' OR name = 'watch-flow'`);
console.log(p[0]?.values ?? 'NOT FOUND');

console.log('\n=== Agents in watch-flow ===');
const a = db.exec(`SELECT id, name, kind, command, args_template, cwd FROM agents WHERE project_id IN (SELECT id FROM projects WHERE name = 'watch-flow')`);
console.log(a[0]?.values ?? 'NONE');

console.log('\n=== All recent messages ===');
const m = db.exec(`
  SELECT m.id, m.project_id, p.name as proj_name, m.sender, m.sender_name, m.status, m.retry_count, length(m.content) as len, substr(m.content, 1, 60) as preview, m.parent_id, datetime(m.created_at/1000, 'unixepoch') as t
  FROM messages m LEFT JOIN projects p ON p.id = m.project_id
  ORDER BY m.created_at DESC LIMIT 20
`);
console.log('count:', m[0]?.values?.length);
for (const r of m[0]?.values ?? []) console.log(' ', r);

console.log('\n=== Any streaming messages right now? ===');
const s = db.exec(`SELECT m.id, p.name, m.status, m.retry_count, datetime(m.created_at/1000,'unixepoch') as t FROM messages m JOIN projects p ON p.id=m.project_id WHERE m.status = 'streaming'`);
console.log(s[0]?.values?.length, 'streaming messages:');
for (const r of s[0]?.values ?? []) console.log(' ', r);
