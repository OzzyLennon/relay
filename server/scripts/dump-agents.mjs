import { readFileSync } from 'node:fs';
import initSqlJs from 'sql.js';

const SQL = await initSqlJs();
const db = new SQL.Database(readFileSync('data/hub.db'));

const dump = (label, sql) => {
  console.log('=== ' + label + ' ===');
  const r = db.exec(sql);
  if (!r[0]) { console.log('  (empty)'); return; }
  console.log('  cols: ' + r[0].columns.join(' | '));
  for (const row of r[0].values) console.log('  ' + row.map((v) => String(v)).join(' | '));
};

dump('AGENTS', 'SELECT id, name, kind, command, args_template, cwd, system_prompt FROM agents');
dump('PROJECTS', "SELECT id, name, timeout_seconds, max_retries FROM projects");
dump('RECENT MESSAGES (latest 8)', "SELECT id, status, sender_name, length(content) AS len, created_at FROM messages ORDER BY created_at DESC LIMIT 8");
dump('STREAMING MESSAGES', "SELECT id, status, sender_name, created_at FROM messages WHERE status = 'streaming'");
