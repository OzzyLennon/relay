import { getDb, saveDb } from '../db.js';
import { nanoid } from 'nanoid';

export interface Skill {
  id: string;
  name: string;
  description: string;
  category: string;
  systemPrompt: string;
  argsTemplate: string[];
  icon: string;
  projectId: string | null;
  isBuiltin: boolean;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
}

const SKILL_COLUMNS =
  'id, name, description, category, system_prompt, args_template, icon, ' +
  'project_id, is_builtin, created_by, created_at, updated_at';

function rowToSkill(r: unknown[]): Skill {
  let args: string[] = [];
  try { args = JSON.parse(r[5] as string); } catch { args = []; }
  return {
    id: r[0] as string,
    name: r[1] as string,
    description: r[2] as string,
    category: r[3] as string,
    systemPrompt: r[4] as string,
    argsTemplate: args,
    icon: r[6] as string,
    projectId: (r[7] as string | null) ?? null,
    isBuiltin: ((r[8] as number) ?? 0) === 1,
    createdBy: (r[9] as string | null) ?? null,
    createdAt: (r[10] as number) ?? 0,
    updatedAt: (r[11] as number) ?? 0,
  };
}

export const skillsService = {
  list(): Skill[] {
    const results = getDb().exec(
      `SELECT ${SKILL_COLUMNS} FROM skills ORDER BY category, name`,
    );
    return (results[0]?.values ?? []).map(rowToSkill);
  },

  listForProject(projectId: string): Skill[] {
    const results = getDb().exec(
      `SELECT ${SKILL_COLUMNS} FROM skills
       WHERE project_id = ? OR project_id IS NULL
       ORDER BY is_builtin DESC, category, name`,
      [projectId],
    );
    return (results[0]?.values ?? []).map(rowToSkill);
  },

  get(id: string): Skill | null {
    const results = getDb().exec(
      `SELECT ${SKILL_COLUMNS} FROM skills WHERE id = ?`,
      [id],
    );
    const row = results[0]?.values[0];
    return row ? rowToSkill(row) : null;
  },

  listByAgent(agentId: string): Skill[] {
    const cols = SKILL_COLUMNS.split(', ').map((c) => `s.${c}`).join(', ');
    const results = getDb().exec(
      `SELECT ${cols} FROM skills s
       JOIN agent_skills ags ON s.id = ags.skill_id
       WHERE ags.agent_id = ?`,
      [agentId],
    );
    return (results[0]?.values ?? []).map(rowToSkill);
  },

  create(input: {
    name: string;
    description: string;
    category: string;
    systemPrompt: string;
    argsTemplate?: string[];
    icon?: string;
    projectId: string;
    createdBy?: string;
  }): Skill {
    const db = getDb();
    const id = nanoid(8);
    const now = Date.now();
    db.run(
      `INSERT INTO skills
        (id, name, description, category, system_prompt, args_template, icon,
         project_id, is_builtin, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        id, input.name, input.description, input.category, input.systemPrompt,
        JSON.stringify(input.argsTemplate ?? []), input.icon ?? '🛠',
        input.projectId, input.createdBy ?? null, now, now,
      ],
    );
    saveDb();
    return this.get(id)!;
  },

  update(id: string, fields: Partial<{
    name: string;
    description: string;
    category: string;
    systemPrompt: string;
    argsTemplate: string[];
    icon: string;
  }>): Skill | null {
    const existing = this.get(id);
    if (!existing) return null;
    if (existing.isBuiltin) {
      throw new Error('Cannot edit built-in skill');
    }
    const db = getDb();
    const parts: string[] = [];
    const vals: (string | number)[] = [];
    if (fields.name !== undefined) { parts.push('name = ?'); vals.push(fields.name); }
    if (fields.description !== undefined) { parts.push('description = ?'); vals.push(fields.description); }
    if (fields.category !== undefined) { parts.push('category = ?'); vals.push(fields.category); }
    if (fields.systemPrompt !== undefined) { parts.push('system_prompt = ?'); vals.push(fields.systemPrompt); }
    if (fields.argsTemplate !== undefined) { parts.push('args_template = ?'); vals.push(JSON.stringify(fields.argsTemplate)); }
    if (fields.icon !== undefined) { parts.push('icon = ?'); vals.push(fields.icon); }
    if (parts.length === 0) return existing;
    parts.push('updated_at = ?');
    vals.push(Date.now(), id);
    db.run(`UPDATE skills SET ${parts.join(', ')} WHERE id = ?`, vals);
    saveDb();
    return this.get(id);
  },

  delete(id: string): boolean {
    const existing = this.get(id);
    if (!existing) return false;
    if (existing.isBuiltin) {
      throw new Error('Cannot delete built-in skill');
    }
    getDb().run('DELETE FROM agent_skills WHERE skill_id = ?', [id]);
    getDb().run('DELETE FROM skills WHERE id = ?', [id]);
    saveDb();
    return true;
  },

  assignToAgent(agentId: string, skillId: string): void {
    getDb().run(
      'INSERT OR IGNORE INTO agent_skills (agent_id, skill_id) VALUES (?, ?)',
      [agentId, skillId],
    );
    saveDb();
  },

  removeFromAgent(agentId: string, skillId: string): void {
    getDb().run('DELETE FROM agent_skills WHERE agent_id = ? AND skill_id = ?', [agentId, skillId]);
    saveDb();
  },

  clearAgentSkills(agentId: string): void {
    getDb().run('DELETE FROM agent_skills WHERE agent_id = ?', [agentId]);
    saveDb();
  },
};
