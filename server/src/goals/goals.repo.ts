import type { SqlValue } from 'sql.js';
import { getDb, saveDb } from '../db.js';
import { nanoid } from 'nanoid';

export type GoalStatus = 'pending' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';

export interface Subtask {
  id: string;
  description: string;
  status: 'pending' | 'done';
  completedAt?: number;
}

export interface Goal {
  id: string;
  projectId: string;
  agentId: string;
  userId: string | null;
  title: string;
  description: string;
  status: GoalStatus;
  maxRounds: number;
  currentRound: number;
  subtasks: Subtask[];
  lastMessageId: string | null;
  progressReport: string;
  rollingSummary: string;
  createdAt: number;
  updatedAt: number;
  lastActivity: number;
}

interface GoalRow {
  id: string;
  project_id: string;
  agent_id: string;
  user_id: string | null;
  title: string;
  description: string;
  status: string;
  max_rounds: number;
  current_round: number;
  subtasks: string;
  last_message_id: string | null;
  progress_report: string;
  created_at: number;
  updated_at: number;
  last_activity: number;
}

function rowToGoal(r: unknown[]): Goal {
  let subtasks: Subtask[] = [];
  try { subtasks = JSON.parse(r[9] as string); } catch { subtasks = []; }
  return {
    id: r[0] as string,
    projectId: r[1] as string,
    agentId: r[2] as string,
    userId: r[3] as string | null,
    title: r[4] as string,
    description: r[5] as string,
    status: r[6] as GoalStatus,
    maxRounds: r[7] as number,
    currentRound: r[8] as number,
    subtasks,
    lastMessageId: r[10] as string | null,
    progressReport: r[11] as string,
    rollingSummary: r[12] as string,
    createdAt: r[13] as number,
    updatedAt: r[14] as number,
    lastActivity: r[15] as number,
  };
}

function queryAll(sql: string, params: unknown[] = []): unknown[][] {
  const results = getDb().exec(sql, params as Parameters<ReturnType<typeof getDb>['exec']>[1]);
  return results[0]?.values ?? [];
}

function queryOne(sql: string, params: unknown[] = []): unknown[] | null {
  return queryAll(sql, params)[0] ?? null;
}

export const goalsRepo = {
  listByProject(projectId: string): Goal[] {
    return queryAll(
      'SELECT id, project_id, agent_id, user_id, title, description, status, max_rounds, current_round, subtasks, last_message_id, progress_report, rolling_summary, created_at, updated_at, last_activity FROM goals WHERE project_id = ? ORDER BY created_at DESC',
      [projectId],
    ).map(rowToGoal);
  },

  listActive(): Goal[] {
    return queryAll(
      "SELECT id, project_id, agent_id, user_id, title, description, status, max_rounds, current_round, subtasks, last_message_id, progress_report, rolling_summary, created_at, updated_at, last_activity FROM goals WHERE status = 'running' ORDER BY last_activity ASC",
    ).map(rowToGoal);
  },

  get(id: string): Goal | null {
    const row = queryOne('SELECT id, project_id, agent_id, user_id, title, description, status, max_rounds, current_round, subtasks, last_message_id, progress_report, rolling_summary, created_at, updated_at, last_activity FROM goals WHERE id = ?', [id]);
    return row ? rowToGoal(row) : null;
  },

  create(input: {
    projectId: string;
    agentId: string;
    userId?: string;
    title: string;
    description: string;
    maxRounds?: number;
  }): Goal {
    const db = getDb();
    const id = nanoid(12);
    const now = Date.now();
    db.run(
      `INSERT INTO goals
        (id, project_id, agent_id, user_id, title, description, status,
         max_rounds, current_round, subtasks, last_message_id, progress_report,
         created_at, updated_at, last_activity)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, 0, '[]', NULL, '', ?, ?, ?)`,
      [
        id, input.projectId, input.agentId,
        input.userId ?? null,
        input.title, input.description,
        input.maxRounds ?? 10,
        now, now, now,
      ],
    );
    saveDb();
    return {
      id,
      projectId: input.projectId,
      agentId: input.agentId,
      userId: input.userId ?? null,
      title: input.title,
      description: input.description,
      status: 'pending',
      maxRounds: input.maxRounds ?? 10,
      currentRound: 0,
      subtasks: [],
      lastMessageId: null,
      progressReport: '',
      rollingSummary: '',
      createdAt: now,
      updatedAt: now,
      lastActivity: now,
    };
  },

  update(id: string, fields: Partial<{
    status: GoalStatus;
    currentRound: number;
    subtasks: Subtask[];
    lastMessageId: string | null;
    progressReport: string;
    rollingSummary: string;
  }>): Goal | null {
    const existing = this.get(id);
    if (!existing) return null;
    const now = Date.now();
    const db = getDb();
    const parts: string[] = [];
    const vals: SqlValue[] = [];

    if (fields.status !== undefined) { parts.push('status = ?'); vals.push(fields.status); }
    if (fields.currentRound !== undefined) { parts.push('current_round = ?'); vals.push(fields.currentRound); }
    if (fields.subtasks !== undefined) { parts.push('subtasks = ?'); vals.push(JSON.stringify(fields.subtasks)); }
    if (fields.lastMessageId !== undefined) { parts.push('last_message_id = ?'); vals.push(fields.lastMessageId); }
    if (fields.progressReport !== undefined) { parts.push('progress_report = ?'); vals.push(fields.progressReport); }
    if (fields.rollingSummary !== undefined) { parts.push('rolling_summary = ?'); vals.push(fields.rollingSummary); }

    parts.push('updated_at = ?', 'last_activity = ?');
    vals.push(now, now, id);

    db.run(`UPDATE goals SET ${parts.join(', ')} WHERE id = ?`, vals);
    saveDb();
    return this.get(id);
  },

  delete(id: string): boolean {
    const db = getDb();
    const row = queryOne('SELECT id FROM goals WHERE id = ?', [id]);
    if (!row) return false;
    db.run('DELETE FROM goals WHERE id = ?', [id]);
    saveDb();
    return true;
  },
};
