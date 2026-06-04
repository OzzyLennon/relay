import initSqlJs from 'sql.js';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { nanoid } from 'nanoid';

const SQL = await initSqlJs();
const dbPath = './data/hub.db';
const buf = readFileSync(dbPath);
const db = new SQL.Database(buf);

const id = nanoid(12);
const now = Date.now();
const userId = 'test_user_id';
const name = 'probe-insert';

try {
  db.run(
    `INSERT INTO projects
      (id, name, description, context_budget, max_context_messages, summarize_trigger,
       timeout_seconds, max_retries, enable_project_context, user_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, name, null, 16000, 30, 0.7, 60, 2, 1, userId, now, now],
  );
  console.log('INSERT OK, id=', id);
  db.run('DELETE FROM projects WHERE id = ?', [id]);
  const out = Buffer.from(db.export());
  writeFileSync(dbPath, out);
  console.log('ROLLBACK OK');
} catch (e) {
  console.log('INSERT FAILED:', e.message);
  console.log('full error:', JSON.stringify(e, null, 2));
}
