import type { SqlValue } from 'sql.js';
import { getDb, saveDb } from '../db.js';
import { nanoid } from 'nanoid';
import type { McpServerConfig } from '../bridge/mcp-client.js';

export type AgentKind = 'claude-code' | 'codex' | 'shell' | 'cloud';
export type AgentType = 'coding' | 'general';

export interface Agent {
  id: string;
  projectId: string;
  userId: string | null;
  name: string;
  kind: AgentKind;
  type: AgentType;
  command: string;
  argsTemplate: string[];
  cwd: string | null;
  avatar: string | null;
  systemPrompt: string | null;
  mcpServers: McpServerConfig[];
  createdAt: number;
}

function rowToAgent(v: unknown[]): Agent {
  // Schema column order (must match CREATE TABLE / addColumnIfMissing in db.ts):
  //   0:id, 1:project_id, 2:name, 3:kind, 4:command, 5:args_template,
  //   6:cwd, 7:avatar, 8:created_at, 9:system_prompt, 10:type, 11:user_id, 12:mcp_servers
  let mcpServers: McpServerConfig[] = [];
  try { mcpServers = JSON.parse(v[12] as string ?? '[]'); } catch { mcpServers = []; }
  return {
    id: v[0] as string,
    projectId: v[1] as string,
    name: v[2] as string,
    kind: v[3] as AgentKind,
    command: v[4] as string,
    argsTemplate: JSON.parse(v[5] as string) as string[],
    cwd: v[6] as string | null,
    avatar: v[7] as string | null,
    createdAt: v[8] as number,
    systemPrompt: v[9] as string | null,
    type: (v[10] as AgentType) ?? 'general',
    userId: (v[11] as string | null) ?? null,
    mcpServers,
  };
}

function queryAll(sql: string, params: SqlValue[] = []): unknown[][] {
  const results = getDb().exec(sql, params as Parameters<ReturnType<typeof getDb>['exec']>[1]);
  return results[0]?.values ?? [];
}

function queryOne(sql: string, params: SqlValue[] = []): unknown[] | null {
  const rows = queryAll(sql, params);
  return rows[0] ?? null;
}

export const agentsRepo = {
  listByProject(projectId: string): Agent[] {
    return queryAll('SELECT * FROM agents WHERE project_id = ? ORDER BY created_at ASC', [projectId]).map(rowToAgent);
  },

  get(id: string): Agent | null {
    const row = queryOne('SELECT * FROM agents WHERE id = ?', [id]);
    return row ? rowToAgent(row) : null;
  },

  create(input: {
    projectId: string;
    userId: string;
    name: string;
    kind: AgentKind;
    type?: AgentType;
    command: string;
    argsTemplate: string[];
    cwd?: string;
    avatar?: string;
    systemPrompt?: string;
    mcpServers?: McpServerConfig[];
  }): Agent {
    const db = getDb();
    const id = nanoid(10);
    const now = Date.now();
    const agentType = input.type ?? 'general';
    db.run(
      `INSERT INTO agents (id, project_id, user_id, name, kind, command, args_template, cwd, avatar, system_prompt, created_at, type, mcp_servers)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.projectId, input.userId, input.name, input.kind, input.command,
       JSON.stringify(input.argsTemplate), input.cwd ?? null, input.avatar ?? null,
       input.systemPrompt ?? null, now, agentType, JSON.stringify(input.mcpServers ?? [])],
    );
    saveDb();
    return {
      id,
      projectId: input.projectId,
      userId: input.userId,
      name: input.name,
      kind: input.kind,
      type: agentType,
      command: input.command,
      argsTemplate: input.argsTemplate,
      cwd: input.cwd ?? null,
      avatar: input.avatar ?? null,
      systemPrompt: input.systemPrompt ?? null,
      mcpServers: input.mcpServers ?? [],
      createdAt: now,
    };
  },

  update(
    id: string,
    input: {
      name?: string;
      type?: AgentType | null;
      command?: string;
      argsTemplate?: string[];
      cwd?: string | null;
      avatar?: string | null;
      systemPrompt?: string | null;
      mcpServers?: McpServerConfig[] | null;
    },
  ): Agent | null {
    const existing = this.get(id);
    if (!existing) return null;
    const db = getDb();
    const name = input.name ?? existing.name;
    const agentType = input.type === undefined ? existing.type : (input.type ?? 'general');
    const command = input.command ?? existing.command;
    const argsTemplate = input.argsTemplate ?? existing.argsTemplate;
    const cwd = input.cwd === undefined ? existing.cwd : input.cwd;
    const avatar = input.avatar === undefined ? existing.avatar : input.avatar;
    const systemPrompt = input.systemPrompt === undefined ? existing.systemPrompt : input.systemPrompt;
    const mcpServers = input.mcpServers === undefined ? existing.mcpServers : (input.mcpServers ?? []);
    db.run(
      'UPDATE agents SET name=?, type=?, command=?, args_template=?, cwd=?, avatar=?, system_prompt=?, mcp_servers=? WHERE id=?',
      [name, agentType, command, JSON.stringify(argsTemplate), cwd, avatar, systemPrompt, JSON.stringify(mcpServers), id],
    );
    saveDb();
    return {
      ...existing,
      name,
      type: agentType,
      command,
      argsTemplate,
      cwd,
      avatar,
      systemPrompt,
      mcpServers,
    };
  },

  delete(id: string): boolean {
    const db = getDb();
    const before = queryOne('SELECT id FROM agents WHERE id = ?', [id]);
    if (!before) return false;
    db.run('DELETE FROM agents WHERE id = ?', [id]);
    saveDb();
    return true;
  },
};
