import initSqlJs from 'sql.js';
import { readFileSync } from 'node:fs';

const SQL = await initSqlJs();
const db = new SQL.Database(readFileSync('data/hub.db'));

console.log('=== Users ===');
const u = db.exec(`SELECT id, username, created_at FROM users`);
console.log(u[0]?.values ?? 'NONE');
