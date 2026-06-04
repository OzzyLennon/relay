// Cleanup stuck streaming placeholders, then run a fresh end-to-end test
import initSqlJs from 'sql.js';
import { readFileSync, writeFileSync } from 'node:fs';

const SQL = await initSqlJs();
const db = new SQL.Database(readFileSync('data/hub.db'));

// 1) Mark all 'streaming' placeholders (have parent_id) as 'error' so the UI clears them
const r = db.run(
  `UPDATE messages SET status = 'error' WHERE status = 'streaming' AND parent_id IS NOT NULL`,
);
const affected = db.getRowsModified();
writeFileSync('data/hub.db', Buffer.from(db.export()));
console.log(`Marked ${affected} stuck placeholder messages as 'error'`);
