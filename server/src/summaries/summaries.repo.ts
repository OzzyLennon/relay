import type { SqlValue } from 'sql.js';
import { getDb, saveDb } from '../db.js';
import { nanoid } from 'nanoid';

export interface Summary {
  id: string;
  projectId: string;
  messageIds: string[];
  summary: string;
  tokenCount: number;
  keptMessages: number;
  createdAt: number;
}

const COLS = ['id', 'project_id', 'message_ids', 'summary', 'token_count', 'kept_messages', 'created_at'];

function rowToSummary(v: unknown[]): Summary {
  return {
    id: v[0] as string,
    projectId: v[1] as string,
    messageIds: JSON.parse(v[2] as string) as string[],
    summary: v[3] as string,
    tokenCount: v[4] as number,
    keptMessages: v[5] as number,
    createdAt: v[6] as number,
  };
}

function queryAll(sql: string, params: SqlValue[] = []): unknown[][] {
  const results = getDb().exec(sql, params);
  return results[0]?.values ?? [];
}

function queryOne(sql: string, params: SqlValue[] = []): unknown[] | null {
  const rows = queryAll(sql, params);
  return rows[0] ?? null;
}

export const summariesRepo = {
  listByProject(projectId: string): Summary[] {
    return queryAll(
      'SELECT * FROM summaries WHERE project_id = ? ORDER BY created_at ASC',
      [projectId],
    ).map(rowToSummary);
  },

  latest(projectId: string): Summary | null {
    const row = queryOne(
      'SELECT * FROM summaries WHERE project_id = ? ORDER BY created_at DESC LIMIT 1',
      [projectId],
    );
    return row ? rowToSummary(row) : null;
  },

  create(input: {
    projectId: string;
    messageIds: string[];
    summary: string;
    tokenCount: number;
    keptMessages: number;
  }): Summary {
    const db = getDb();
    const id = nanoid(12);
    const now = Date.now();
    db.run(
      'INSERT INTO summaries (id, project_id, message_ids, summary, token_count, kept_messages, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, input.projectId, JSON.stringify(input.messageIds), input.summary, input.tokenCount, input.keptMessages, now],
    );
    saveDb();
    return {
      id,
      projectId: input.projectId,
      messageIds: input.messageIds,
      summary: input.summary,
      tokenCount: input.tokenCount,
      keptMessages: input.keptMessages,
      createdAt: now,
    };
  },
};
