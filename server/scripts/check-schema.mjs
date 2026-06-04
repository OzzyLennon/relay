import initSqlJs from 'sql.js';
import { readFileSync } from 'node:fs';

const SQL = await initSqlJs();
const buf = readFileSync('./data/hub.db');
const db = new SQL.Database(buf);

for (const table of ['projects', 'agents']) {
  const info = db.exec(`PRAGMA table_info(${table})`)[0];
  console.log(`\n=== ${table} columns ===`);
  if (!info) {
    console.log('(no info)');
    continue;
  }
  for (const row of info.values) {
    console.log(`  ${row[0]}\t${row[1]}\t${row[2]}  default=${row[3] ?? 'null'}\tnotnull=${row[4]}`);
  }
}
