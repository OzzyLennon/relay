import initSqlJs from 'sql.js';
import { readFileSync } from 'node:fs';

const SQL = await initSqlJs();
const db = new SQL.Database(readFileSync('data/hub.db'));

console.log('=== trace-v3 agent full row ===');
const a = db.exec(`SELECT * FROM agents WHERE project_id = 'QkeU4eRGrrkc'`);
console.log('cols:', a[0]?.columns);
console.log('vals:', a[0]?.values);

console.log('\n=== agents schema ===');
const s = db.exec(`PRAGMA table_info(agents)`);
for (const r of s[0]?.values ?? []) console.log(' ', r);

console.log('\n=== messages full schema ===');
const m = db.exec(`PRAGMA table_info(messages)`);
for (const r of m[0]?.values ?? []) console.log(' ', r);
