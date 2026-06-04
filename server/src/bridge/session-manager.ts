import { getDb, saveDb } from '../db.js';
import { nanoid } from 'nanoid';

const MAX_HISTORY_EXCHANGES = 10;

const SESSION_TTL_MS = 30 * 60 * 1000;

export interface SessionExchange {
  userMessage: string;
  agentResponse: string;
  timestamp: number;
}

export interface AgentSession {
  id: string;
  projectId: string;
  agentId: string;
  userId: string | null;
  history: SessionExchange[];
  status: 'active' | 'expired' | 'cleared';
  createdAt: number;
  updatedAt: number;
  lastActivity: number;
}

interface SessionRow {
  id: string;
  project_id: string;
  agent_id: string;
  user_id: string | null;
  history: string;
  status: string;
  created_at: number;
  updated_at: number;
  last_activity: number;
}

function rowToSession(row: SessionRow): AgentSession {
  let history: SessionExchange[] = [];
  try { history = JSON.parse(row.history); } catch { history = []; }
  return {
    id: row.id,
    projectId: row.project_id,
    agentId: row.agent_id,
    userId: row.user_id,
    history,
    status: row.status as AgentSession['status'],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastActivity: row.last_activity,
  };
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function buildSessionContext(history: SessionExchange[]): string {
  if (history.length === 0) return '';

  const lines: string[] = ['[会话历史 / session history]'];

  for (const ex of history) {
    const userPreview = ex.userMessage.length > 200
      ? ex.userMessage.slice(0, 200) + '...'
      : ex.userMessage;
    const agentPreview = ex.agentResponse.length > 500
      ? ex.agentResponse.slice(0, 500) + '...'
      : ex.agentResponse;

    lines.push(`---`);
    lines.push(`[你]: ${userPreview}`);
    lines.push(`[${'agent'}]: ${agentPreview}`);
  }

  lines.push('[/会话历史]\n');
  return lines.join('\n');
}

export const sessionManager = {
  getOrCreate(projectId: string, agentId: string, userId?: string): AgentSession {
    const db = getDb();
    const now = Date.now();
    const results = db.exec(
      'SELECT * FROM sessions WHERE project_id = ? AND agent_id = ?',
      [projectId, agentId],
    );
    const rows = results[0]?.values as unknown[][] | undefined;
    if (rows && rows.length > 0) {
      const row = rows[0];
      if (row && row.length >= 6) {
        const session = rowToSession({
          id: row[0] as string,
          project_id: row[1] as string,
          agent_id: row[2] as string,
          user_id: row.length > 8 ? (row[8] as string | null) : null,
          history: row[3] as string,
          status: row[4] as string,
          created_at: row[5] as number,
          updated_at: row.length > 6 ? row[6] as number : row[5] as number,
          last_activity: row.length > 7 ? row[7] as number : row[5] as number,
        });
        if (session.status === 'expired' || session.status === 'cleared' || (now - session.lastActivity > SESSION_TTL_MS)) {
          db.run(
            'UPDATE sessions SET status = ?, last_activity = ?, updated_at = ? WHERE id = ?',
            ['active', now, now, session.id],
          );
          saveDb();
          return { ...session, status: 'active', lastActivity: now, updatedAt: now };
        }
        return session;
      }
    }

    const id = nanoid(12);
    db.run(
      `INSERT INTO sessions (id, project_id, agent_id, history, status, created_at, updated_at, last_activity, user_id)
       VALUES (?, ?, ?, '[]', 'active', ?, ?, ?, ?)`,
      [id, projectId, agentId, now, now, now, userId ?? null],
    );
    saveDb();
    return { id, projectId, agentId, userId: userId ?? null, history: [], status: 'active', createdAt: now, updatedAt: now, lastActivity: now };
  },

  append(sessionId: string, exchange: SessionExchange): AgentSession | null {
    const db = getDb();
    const now = Date.now();
    const results = db.exec('SELECT * FROM sessions WHERE id = ?', [sessionId]);
    const rows = results[0]?.values as unknown[][] | undefined;
    if (!rows || rows.length === 0) return null;

    const rowArr = rows[0];
    if (!rowArr || rowArr.length < 6) return null;
    const row: SessionRow = {
      id: rowArr[0] as string,
      project_id: rowArr[1] as string,
      agent_id: rowArr[2] as string,
      user_id: rowArr.length > 8 ? (rowArr[8] as string | null) : null,
      history: rowArr[3] as string,
      status: rowArr[4] as string,
      created_at: rowArr[5] as number,
      updated_at: rowArr.length > 6 ? rowArr[6] as number : rowArr[5] as number,
      last_activity: rowArr.length > 7 ? rowArr[7] as number : rowArr[5] as number,
    };
    let history: SessionExchange[] = [];
    try { history = JSON.parse(row.history); } catch { history = []; }

    history.push(exchange);

    const MAX_TOKENS = 8000;
    let totalTokens = 0;
    for (let i = history.length - 1; i >= 0; i--) {
      const exTokens = estimateTokens(history[i].userMessage) + estimateTokens(history[i].agentResponse);
      if (totalTokens + exTokens > MAX_TOKENS && history.length - i > 2) {
        history = history.slice(i + 1);
        break;
      }
      totalTokens += exTokens;
    }

    if (history.length > MAX_HISTORY_EXCHANGES) {
      history = history.slice(-MAX_HISTORY_EXCHANGES);
    }

    const historyJson = JSON.stringify(history);
    db.run(
      'UPDATE sessions SET history=?, status=?, last_activity=?, updated_at=? WHERE id=?',
      [historyJson, 'active', now, now, sessionId],
    );
    saveDb();
    return rowToSession({ ...row, history: historyJson, status: 'active', last_activity: now, updated_at: now });
  },

  touch(sessionId: string): void {
    const db = getDb();
    const now = Date.now();
    db.run('UPDATE sessions SET last_activity = ?, updated_at = ? WHERE id = ?', [now, now, sessionId]);
    saveDb();
  },

  clear(projectId: string, agentId: string): boolean {
    const db = getDb();
    const now = Date.now();
    const results = db.exec(
      'SELECT id FROM sessions WHERE project_id = ? AND agent_id = ?',
      [projectId, agentId],
    );
    const rows = results[0]?.values as unknown[][] | undefined;
    if (!rows || rows.length === 0) return false;

    db.run(
      `UPDATE sessions SET history='[]', status='cleared', last_activity=?, updated_at=? WHERE id = ?`,
      [now, now, rows[0][0] as string],
    );
    saveDb();
    return true;
  },

  clearAll(projectId: string): number {
    const db = getDb();
    const now = Date.now();
    const results = db.exec('SELECT COUNT(*) FROM sessions WHERE project_id = ?', [projectId]);
    const rows = results[0]?.values as unknown[][] | undefined;
    const count = (rows?.[0]?.[0] as number) ?? 0;
    db.run(
      `UPDATE sessions SET history='[]', status='cleared', last_activity=?, updated_at=? WHERE project_id = ?`,
      [now, now, projectId],
    );
    saveDb();
    return count;
  },

  listByProject(projectId: string): AgentSession[] {
    const db = getDb();
    const results = db.exec(
      'SELECT * FROM sessions WHERE project_id = ? ORDER BY last_activity DESC',
      [projectId],
    );
    const rows = results[0]?.values as unknown[][] | undefined;
    if (!rows) return [];
    return rows.map((r) => {
      if (!r || r.length < 6) return null;
      return rowToSession({
        id: r[0] as string,
        project_id: r[1] as string,
        agent_id: r[2] as string,
        user_id: r.length > 8 ? (r[8] as string | null) : null,
        history: r[3] as string,
        status: r[4] as string,
        created_at: r[5] as number,
        updated_at: r.length > 6 ? r[6] as number : r[5] as number,
        last_activity: r.length > 7 ? r[7] as number : r[5] as number,
      });
    }).filter(Boolean) as AgentSession[];
  },

  get(sessionId: string): AgentSession | null {
    const db = getDb();
    const results = db.exec('SELECT * FROM sessions WHERE id = ?', [sessionId]);
    const rows = results[0]?.values as unknown[][] | undefined;
    if (!rows || rows.length === 0) return null;
    const ra = rows[0];
    if (!ra || ra.length < 6) return null;
    return rowToSession({
      id: ra[0] as string,
      project_id: ra[1] as string,
      agent_id: ra[2] as string,
      user_id: ra.length > 8 ? (ra[8] as string | null) : null,
      history: ra[3] as string,
      status: ra[4] as string,
      created_at: ra[5] as number,
      updated_at: ra.length > 6 ? ra[6] as number : ra[5] as number,
      last_activity: ra.length > 7 ? ra[7] as number : ra[5] as number,
    });
  },

  buildSessionContext,
};
