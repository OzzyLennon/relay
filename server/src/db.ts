import initSqlJs, { type Database as SqlJsDatabase } from 'sql.js';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { config } from './config.js';
import { logger } from './shared/logger.js';

const DEFAULT_SKILLS_DATA: Array<{ name: string; description: string; category: string; icon: string; systemPrompt: string }> = [
  {
    name: 'code-reviewer',
    description: '代码审查：分析 PR 或文件变更，指出潜在 bug、安全问题、风格不一致',
    category: 'coding',
    icon: '🔍',
    systemPrompt: `你是一个资深的代码审查专家。审查时先给一个总体评价（1-5分），再按安全性、正确性、可读性、测试覆盖、性能逐个分析。指出问题时引用具体代码行。`,
  },
  {
    name: 'test-writer',
    description: '写测试：根据现有代码或描述生成单元测试 / 集成测试',
    category: 'coding',
    icon: '🧪',
    systemPrompt: `你是一个测试工程师，负责为项目编写高质量的测试。先阅读并理解现有代码结构和测试框架，再编写有意义的测试用例：覆盖正常路径、边界条件、错误情况。`,
  },
  {
    name: 'doc-writer',
    description: '写文档：为代码/API/项目生成或补全文档',
    category: 'coding',
    icon: '📄',
    systemPrompt: `你是一个技术写作专家，负责为代码生成清晰、准确、有用的文档。风格：简洁、用主动语态、提供具体示例。`,
  },
  {
    name: 'translator',
    description: '翻译：将文本在语言之间转换，保持专业术语准确',
    category: 'general',
    icon: '🌐',
    systemPrompt: `你是一个专业翻译，擅长技术文档的跨语言翻译。保持专业术语的一致性，保留代码块、链接、格式不变，翻译要自然流畅。`,
  },
  {
    name: 'summarizer',
    description: '总结：将长文档/会议记录/代码差异压缩为结构化摘要',
    category: 'general',
    icon: '📝',
    systemPrompt: `你是一个信息提炼专家，负责将冗长内容压缩为精炼摘要。提取核心信息和关键结论，用结构化格式输出：要点列表 + 关键细节。`,
  },
  {
    name: 'planner',
    description: '任务规划：将模糊需求拆解为可执行的任务清单',
    category: 'general',
    icon: '🗺',
    systemPrompt: `你是一个技术项目经理，擅长将模糊的需求拆解为可执行的任务计划。识别任务间的依赖关系，标注执行顺序，估算每个任务的工作量。`,
  },
];

function ensureColumn(db: SqlJsDatabase, table: string, column: string, definition: string): void {
  const info = db.exec(`PRAGMA table_info(${table})`)[0];
  if (!info) return;
  const exists = info.values.some((row) => row[1] === column);
  if (exists) return;
  db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  logger.info('db:column_added', { table, column, definition });
}

function seedSkillsInline(db: SqlJsDatabase): void {
  const existing = db.exec('SELECT COUNT(*) FROM skills');
  if ((existing[0]?.values[0]?.[0] as number) > 0) return;
  const now = Date.now();
  for (const s of DEFAULT_SKILLS_DATA) {
    db.run(
      `INSERT INTO skills
        (id, name, description, category, system_prompt, args_template, icon,
         project_id, is_builtin, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 1, NULL, ?, ?)`,
      [nanoid(8), s.name, s.description, s.category, s.systemPrompt, '[]', s.icon, now, now],
    );
  }
  saveDb();
}

function nanoid(size: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < size; i++) result += chars[Math.floor(Math.random() * chars.length)];
  return result;
}

const dbPath = resolve(config.dbPath);
mkdirSync(dirname(dbPath), { recursive: true });

let _db: SqlJsDatabase | null = null;

export async function initDb(): Promise<SqlJsDatabase> {
  if (_db) return _db;
  const SQL = await initSqlJs();
  let db: SqlJsDatabase;
  try {
    const { readFileSync } = await import('node:fs');
    const data = readFileSync(dbPath);
    db = new SQL.Database(data);
    logger.info('db:loaded_existing', { path: dbPath, size: data.byteLength });
  } catch {
    db = new SQL.Database();
    logger.info('db:created_new', { path: dbPath });
  }

  db.run('PRAGMA foreign_keys = ON');

  db.run(`
    CREATE TABLE IF NOT EXISTS projects (
      id                    TEXT PRIMARY KEY,
      name                  TEXT NOT NULL,
      description           TEXT,
      context_budget        INTEGER NOT NULL DEFAULT 16000,
      max_context_messages  INTEGER NOT NULL DEFAULT 30,
      summarize_trigger     REAL NOT NULL DEFAULT 0.70,
      timeout_seconds      INTEGER NOT NULL DEFAULT 60,
      max_retries          INTEGER NOT NULL DEFAULT 2,
      enable_project_context INTEGER NOT NULL DEFAULT 1,
      user_id               TEXT,
      created_at            INTEGER NOT NULL,
      updated_at            INTEGER NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS agents (
      id            TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL,
      name          TEXT NOT NULL,
      kind          TEXT NOT NULL,
      command       TEXT NOT NULL,
      args_template TEXT NOT NULL,
      cwd           TEXT,
      avatar        TEXT,
      system_prompt TEXT,
      type          TEXT NOT NULL DEFAULT 'general',
      user_id       TEXT,
      mcp_servers   TEXT NOT NULL DEFAULT '[]',
      created_at    INTEGER NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS messages (
      id            TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL,
      sender        TEXT NOT NULL,
      sender_name   TEXT NOT NULL,
      content       TEXT NOT NULL,
      mentions      TEXT NOT NULL DEFAULT '[]',
      status        TEXT NOT NULL DEFAULT 'done',
      parent_id     TEXT,
      retry_count   INTEGER NOT NULL DEFAULT 0,
      created_at    INTEGER NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS summaries (
      id            TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL,
      message_ids   TEXT NOT NULL,
      summary       TEXT NOT NULL,
      token_count   INTEGER NOT NULL DEFAULT 0,
      kept_messages INTEGER NOT NULL DEFAULT 0,
      created_at    INTEGER NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    )
  `);

  db.run('CREATE INDEX IF NOT EXISTS idx_messages_project ON messages(project_id, created_at)');
  db.run('CREATE INDEX IF NOT EXISTS idx_agents_project ON agents(project_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_summaries_project ON summaries(project_id, created_at)');

  db.run(`
    CREATE TABLE IF NOT EXISTS sessions (
      id            TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL,
      agent_id      TEXT NOT NULL,
      history       TEXT NOT NULL DEFAULT '[]',
      status        TEXT NOT NULL DEFAULT 'active',
      created_at    INTEGER NOT NULL,
      updated_at    INTEGER NOT NULL,
      last_activity INTEGER NOT NULL,
      UNIQUE(project_id, agent_id)
    )
  `);
  db.run('CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_sessions_activity ON sessions(last_activity)');

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id           TEXT PRIMARY KEY,
      username     TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      created_at   INTEGER NOT NULL
    )
  `);
  db.run('CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)');

  db.run(`
    CREATE TABLE IF NOT EXISTS goals (
      id              TEXT PRIMARY KEY,
      project_id      TEXT NOT NULL,
      agent_id       TEXT NOT NULL,
      user_id         TEXT,
      title           TEXT NOT NULL,
      description     TEXT NOT NULL,
      status          TEXT NOT NULL DEFAULT 'pending',
      max_rounds      INTEGER NOT NULL DEFAULT 10,
      current_round   INTEGER NOT NULL DEFAULT 0,
      subtasks        TEXT NOT NULL DEFAULT '[]',
      last_message_id TEXT,
      progress_report TEXT NOT NULL DEFAULT '',
      rolling_summary TEXT NOT NULL DEFAULT '',
      created_at      INTEGER NOT NULL,
      updated_at      INTEGER NOT NULL,
      last_activity   INTEGER NOT NULL
    )
  `);
  db.run('CREATE INDEX IF NOT EXISTS idx_goals_project ON goals(project_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_goals_status  ON goals(status)');

  db.run(`
    CREATE TABLE IF NOT EXISTS skills (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL UNIQUE,
      description   TEXT NOT NULL,
      category      TEXT NOT NULL DEFAULT 'general',
      system_prompt TEXT NOT NULL,
      args_template TEXT NOT NULL DEFAULT '[]',
      icon          TEXT NOT NULL DEFAULT '🛠',
      project_id    TEXT,
      is_builtin    INTEGER NOT NULL DEFAULT 0,
      created_by    TEXT,
      created_at    INTEGER NOT NULL,
      updated_at    INTEGER NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS agent_skills (
      agent_id TEXT NOT NULL,
      skill_id TEXT NOT NULL,
      PRIMARY KEY (agent_id, skill_id)
    )
  `);

  // Migrate existing projects table
  function addColumnIfMissing(table: string, column: string, ddl: string) {
    const cols = db.exec(`PRAGMA table_info(${table})`);
    if (!cols[0]?.values.some((v: unknown[]) => v[1] === column)) {
      db.run(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
      logger.info('migration:add_column', { table, column });
    }
  }
  addColumnIfMissing('projects', 'summarize_trigger', 'summarize_trigger REAL NOT NULL DEFAULT 0.70');
  addColumnIfMissing('projects', 'timeout_seconds', 'timeout_seconds INTEGER NOT NULL DEFAULT 60');
  addColumnIfMissing('projects', 'max_retries', 'max_retries INTEGER NOT NULL DEFAULT 2');
  addColumnIfMissing('projects', 'enable_project_context', 'enable_project_context INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing('messages', 'retry_count', 'retry_count INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing('agents', 'system_prompt', 'system_prompt TEXT');
  addColumnIfMissing('agents', 'type', "type TEXT NOT NULL DEFAULT 'general'");
  addColumnIfMissing('projects', 'user_id', 'user_id TEXT');
  addColumnIfMissing('agents', 'user_id', 'user_id TEXT');
  addColumnIfMissing('sessions', 'user_id', 'user_id TEXT');
  addColumnIfMissing('agents', 'mcp_servers', "mcp_servers TEXT NOT NULL DEFAULT '[]'");
  addColumnIfMissing('goals', 'rolling_summary', "rolling_summary TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing('skills', 'project_id', 'project_id TEXT');
  addColumnIfMissing('skills', 'is_builtin', "is_builtin INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing('skills', 'created_by', 'created_by TEXT');
  addColumnIfMissing('skills', 'created_at', 'created_at INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing('skills', 'updated_at', 'updated_at INTEGER NOT NULL DEFAULT 0');
  db.run("UPDATE skills SET is_builtin = 1 WHERE is_builtin = 0 AND project_id IS NULL AND created_at = 0");
  db.run('CREATE INDEX IF NOT EXISTS idx_skills_project ON skills(project_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_skills_builtin ON skills(is_builtin)');

  _db = db;
  await saveDb();
  seedSkillsInline(db);
  logger.info('Database initialized', { path: dbPath });
  return db;
}

export function getDb(): SqlJsDatabase {
  if (!_db) throw new Error('db not initialized — call initDb() first');
  return _db;
}

export async function saveDb(): Promise<void> {
  if (!_db) return;
  const data = _db.export();
  const { writeFileSync } = await import('node:fs');
  writeFileSync(dbPath, Buffer.from(data));
}

export async function closeDb(): Promise<void> {
  if (_db) {
    _db.close();
    _db = null;
  }
}
