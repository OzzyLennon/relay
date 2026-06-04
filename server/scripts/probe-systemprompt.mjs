import initSqlJs from 'sql.js';
import { readFileSync } from 'node:fs';

const SQL = await initSqlJs();
const db = new SQL.Database(readFileSync('data/hub.db'));

console.log('=== trace-v3 agent (the one I just created) ===');
const a = db.exec(`
  SELECT id, name, kind, system_prompt, typeof(system_prompt) as sp_type, length(system_prompt) as sp_len
  FROM agents WHERE project_id = 'QkeU4eRGrrkc'
`);
console.log(a[0]?.values);

console.log('\n=== watch-flow agent ===');
const b = db.exec(`
  SELECT id, name, kind, system_prompt, typeof(system_prompt) as sp_type, length(system_prompt) as sp_len
  FROM agents WHERE project_id = 'G-yGgNsONT6m'
`);
console.log(b[0]?.values);

console.log('\n=== agents with non-null system_prompt but numeric type ===');
const c = db.exec(`
  SELECT id, name, system_prompt, typeof(system_prompt) as sp_type FROM agents WHERE system_prompt IS NOT NULL LIMIT 10
`);
console.log(c[0]?.values);
