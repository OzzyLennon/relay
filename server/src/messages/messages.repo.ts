import type { SqlValue } from 'sql.js';
import { getDb, saveDb } from '../db.js';
import { nanoid } from 'nanoid';

export type MessageStatus = 'streaming' | 'done' | 'error' | 'cancelled' | 'timeout';

export interface Message {
  id: string;
  projectId: string;
  sender: string;
  senderName: string;
  content: string;
  mentions: string[];
  status: MessageStatus;
  parentId: string | null;
  retryCount: number;
  createdAt: number;
}

function rowToMessage(v: unknown[]): Message {
  return {
    id: v[0] as string,
    projectId: v[1] as string,
    sender: v[2] as string,
    senderName: v[3] as string,
    content: v[4] as string,
    mentions: JSON.parse(v[5] as string) as string[],
    status: v[6] as MessageStatus,
    parentId: v[7] as string | null,
    createdAt: v[8] as number,
    retryCount: v[9] as number,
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

export const messagesRepo = {
  listByProject(projectId: string, limit = 500): Message[] {
    return queryAll(
      `SELECT * FROM (
        SELECT * FROM messages WHERE project_id = ? ORDER BY created_at DESC LIMIT ?
      ) ORDER BY created_at ASC`,
      [projectId, limit],
    ).map(rowToMessage);
  },

  get(id: string): Message | null {
    const row = queryOne('SELECT * FROM messages WHERE id = ?', [id]);
    return row ? rowToMessage(row) : null;
  },

  create(input: {
    projectId: string;
    sender: string;
    senderName: string;
    content: string;
    mentions?: string[];
    status?: MessageStatus;
    parentId?: string | null;
    retryCount?: number;
  }): Message {
    const db = getDb();
    const id = nanoid(14);
    const now = Date.now();
    db.run(
      `INSERT INTO messages
        (id, project_id, sender, sender_name, content, mentions, status, parent_id, retry_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, input.projectId, input.sender, input.senderName, input.content,
        JSON.stringify(input.mentions ?? []),
        input.status ?? 'done',
        input.parentId ?? null,
        input.retryCount ?? 0,
        now,
      ],
    );
    saveDb();
    return {
      id, projectId: input.projectId, sender: input.sender, senderName: input.senderName,
      content: input.content, mentions: input.mentions ?? [], status: input.status ?? 'done',
      parentId: input.parentId ?? null, retryCount: input.retryCount ?? 0, createdAt: now,
    };
  },

  appendChunk(id: string, chunk: string) {
    getDb().run('UPDATE messages SET content = content || ? WHERE id = ?', [chunk, id]);
  },

  updateStatus(id: string, status: MessageStatus) {
    getDb().run('UPDATE messages SET status = ? WHERE id = ?', [status, id]);
    saveDb();
  },

  resetContent(id: string) {
    getDb().run('UPDATE messages SET content = ? WHERE id = ?', ['', id]);
  },

  incrementRetry(id: string): number {
    const db = getDb();
    db.run('UPDATE messages SET retry_count = retry_count + 1 WHERE id = ?', [id]);
    const row = queryOne('SELECT retry_count FROM messages WHERE id = ?', [id]);
    return (row?.[0] as number) ?? 0;
  },

  getRetryCount(id: string): number {
    const row = queryOne('SELECT retry_count FROM messages WHERE id = ?', [id]);
    return (row?.[0] as number) ?? 0;
  },
};
