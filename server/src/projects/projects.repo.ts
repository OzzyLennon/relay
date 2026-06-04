import type { SqlValue } from 'sql.js';
import { getDb, saveDb } from '../db.js';
import { nanoid } from 'nanoid';
import { DEFAULT_CONTEXT_BUDGET, DEFAULT_MAX_MESSAGES } from '../bridge/context-window.js';

export interface Project {
  id: string;
  name: string;
  description: string | null;
  contextBudget: number;
  maxContextMessages: number;
  summarizeTrigger: number;
  timeoutSeconds: number;
  maxRetries: number;
  enableProjectContext: boolean;
  userId: string | null;
  createdAt: number;
  updatedAt: number;
}

function rowToProject(v: unknown[]): Project {
  return {
    id: v[0] as string,
    name: v[1] as string,
    description: v[2] as string | null,
    contextBudget: v[3] as number,
    maxContextMessages: v[4] as number,
    summarizeTrigger: v[5] as number,
    createdAt: v[6] as number,
    updatedAt: v[7] as number,
    timeoutSeconds: v[8] as number,
    maxRetries: v[9] as number,
    enableProjectContext: Boolean(v[10]),
    userId: (v[11] as string | null) ?? null,
  };
}

function queryOne(sql: string, params: SqlValue[] = []): unknown[] | null {
  const results = getDb().exec(sql, params);
  return results[0]?.values[0] ?? null;
}

function queryAll(sql: string, params: SqlValue[] = []): unknown[][] {
  const results = getDb().exec(sql, params);
  return results[0]?.values ?? [];
}

export const projectsRepo = {
  list(): Project[] {
    return queryAll('SELECT * FROM projects ORDER BY updated_at DESC').map(rowToProject);
  },

  listByUser(userId: string): Project[] {
    return queryAll(
      'SELECT * FROM projects WHERE user_id = ? ORDER BY updated_at DESC',
      [userId],
    ).map(rowToProject);
  },

  get(id: string): Project | null {
    const row = queryOne('SELECT * FROM projects WHERE id = ?', [id]);
    return row ? rowToProject(row) : null;
  },

  create(input: { name: string; description?: string }, userId: string): Project {
    const db = getDb();
    const id = nanoid(12);
    const now = Date.now();
    db.run(
      `INSERT INTO projects
        (id, name, description, context_budget, max_context_messages, summarize_trigger,
         timeout_seconds, max_retries, enable_project_context, user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, input.name, input.description ?? null,
        DEFAULT_CONTEXT_BUDGET, DEFAULT_MAX_MESSAGES, 0.7,
        60, 2, 1, userId, now, now,
      ],
    );
    saveDb();
    return {
      id, name: input.name, description: input.description ?? null,
      contextBudget: DEFAULT_CONTEXT_BUDGET, maxContextMessages: DEFAULT_MAX_MESSAGES,
      summarizeTrigger: 0.7, timeoutSeconds: 60, maxRetries: 2, enableProjectContext: true,
      userId,
      createdAt: now, updatedAt: now,
    };
  },

  update(
    id: string,
    input: {
      name?: string;
      description?: string;
      contextBudget?: number;
      maxContextMessages?: number;
      summarizeTrigger?: number;
      timeoutSeconds?: number;
      maxRetries?: number;
      enableProjectContext?: boolean;
    },
  ): Project | null {
    const existing = this.get(id);
    if (!existing) return null;
    const db = getDb();
    const now = Date.now();
    const name = input.name ?? existing.name;
    const description = input.description ?? existing.description;
    const contextBudget = input.contextBudget ?? existing.contextBudget;
    const maxContextMessages = input.maxContextMessages ?? existing.maxContextMessages;
    const summarizeTrigger = input.summarizeTrigger ?? existing.summarizeTrigger;
    const timeoutSeconds = input.timeoutSeconds ?? existing.timeoutSeconds;
    const maxRetries = input.maxRetries ?? existing.maxRetries;
    const enableProjectContext = input.enableProjectContext ?? existing.enableProjectContext;
    db.run(
      `UPDATE projects SET
         name=?, description=?, context_budget=?, max_context_messages=?,
         summarize_trigger=?, timeout_seconds=?, max_retries=?, enable_project_context=?, updated_at=?
       WHERE id=?`,
      [name, description, contextBudget, maxContextMessages, summarizeTrigger, timeoutSeconds, maxRetries, enableProjectContext ? 1 : 0, now, id],
    );
    saveDb();
    return {
      ...existing, name, description, contextBudget, maxContextMessages,
      summarizeTrigger, timeoutSeconds, maxRetries, enableProjectContext, updatedAt: now,
    };
  },

  delete(id: string): boolean {
    const before = queryOne('SELECT id FROM projects WHERE id = ?', [id]);
    if (!before) return false;
    getDb().run('DELETE FROM projects WHERE id = ?', [id]);
    saveDb();
    return true;
  },

  touch(id: string) {
    getDb().run('UPDATE projects SET updated_at = ? WHERE id = ?', [Date.now(), id]);
  },
};
