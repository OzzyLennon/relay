import { z } from 'zod';
import { NotFoundError, ForbiddenError, ValidationError } from '../shared/errors.js';
import { agentsRepo, type Agent, type AgentKind, type AgentType } from './agents.repo.js';
import { projectsRepo } from '../projects/projects.repo.js';
import { skillsService } from '../skills/skills.service.js';

const KINDS: AgentKind[] = ['claude-code', 'codex', 'shell', 'cloud'];
const TYPES: AgentType[] = ['coding', 'general'];

export const McpServerSchema = z.object({
  name: z.string().min(1).max(60),
  command: z.string().min(1).max(500),
  args: z.array(z.string()).optional(),
  env: z.record(z.string()).optional(),
});

export const CreateAgentSchema = z.object({
  name: z.string().min(1).max(60),
  kind: z.enum(['claude-code', 'codex', 'shell', 'cloud']),
  type: z.enum(['coding', 'general']).optional(),
  command: z.string().min(1).max(500),
  argsTemplate: z.array(z.string()).default([]),
  cwd: z.string().optional(),
  avatar: z.string().optional(),
  systemPrompt: z.string().max(4000).optional(),
  mcpServers: z.array(McpServerSchema).max(10).optional(),
  skillIds: z.array(z.string()).max(10).optional(),
});

export const UpdateAgentSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  type: z.enum(['coding', 'general']).nullable().optional(),
  command: z.string().min(1).max(500).optional(),
  argsTemplate: z.array(z.string()).optional(),
  cwd: z.string().nullable().optional(),
  avatar: z.string().nullable().optional(),
  systemPrompt: z.string().max(4000).nullable().optional(),
  mcpServers: z.array(McpServerSchema).max(10).nullable().optional(),
  skillIds: z.array(z.string()).max(10).optional(),
});

function checkProjectOwnership(projectId: string, userId?: string): void {
  const project = projectsRepo.get(projectId);
  if (!project) throw new NotFoundError('Project', projectId);
  if (userId && project.userId && project.userId !== userId) throw new ForbiddenError();
}

export const agentsService = {
  listByProject(projectId: string, userId?: string): Agent[] {
    checkProjectOwnership(projectId, userId);
    return agentsRepo.listByProject(projectId);
  },

  create(projectId: string, raw: unknown, userId: string): Agent {
    checkProjectOwnership(projectId, userId);
    const parsed = CreateAgentSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError(parsed.error.flatten());
    if (!KINDS.includes(parsed.data.kind)) {
      throw new ValidationError({ kind: 'invalid kind' });
    }

    const skillIds = parsed.data.skillIds ?? [];
    const skills = skillIds.map((sid) => skillsService.get(sid)).filter(Boolean);

    let systemPrompt = parsed.data.systemPrompt;
    if (skills.length > 0 && !systemPrompt) {
      systemPrompt = skills.map((s) => `[${s!.name}]\n${s!.systemPrompt}`).join('\n\n---\n\n');
    }

    const agent = agentsRepo.create({
      projectId,
      userId,
      name: parsed.data.name,
      kind: parsed.data.kind,
      type: parsed.data.type,
      command: parsed.data.command,
      argsTemplate: parsed.data.argsTemplate,
      cwd: parsed.data.cwd,
      avatar: parsed.data.avatar,
      systemPrompt,
      mcpServers: parsed.data.mcpServers ?? [],
    });

    for (const sid of skillIds) skillsService.assignToAgent(agent.id, sid);
    return agent;
  },

  update(id: string, raw: unknown, userId?: string): Agent {
    const parsed = UpdateAgentSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError(parsed.error.flatten());
    const existing = agentsRepo.get(id);
    if (!existing) throw new NotFoundError('Agent', id);
    if (userId) {
      const project = projectsRepo.get(existing.projectId);
      if (project?.userId && project.userId !== userId) throw new ForbiddenError();
    }

    if (parsed.data.skillIds !== undefined) {
      skillsService.clearAgentSkills(id);
      for (const sid of parsed.data.skillIds) skillsService.assignToAgent(id, sid);
    }

    const updated = agentsRepo.update(id, {
      name: parsed.data.name,
      type: parsed.data.type,
      command: parsed.data.command,
      argsTemplate: parsed.data.argsTemplate,
      cwd: parsed.data.cwd,
      avatar: parsed.data.avatar,
      systemPrompt: parsed.data.systemPrompt,
      mcpServers: parsed.data.mcpServers,
    });
    if (!updated) throw new NotFoundError('Agent', id);
    return updated;
  },

  remove(id: string, userId?: string) {
    const existing = agentsRepo.get(id);
    if (!existing) throw new NotFoundError('Agent', id);
    if (userId) {
      const project = projectsRepo.get(existing.projectId);
      if (project?.userId && project.userId !== userId) throw new ForbiddenError();
    }
    skillsService.clearAgentSkills(id);
    const ok = agentsRepo.delete(id);
    if (!ok) throw new NotFoundError('Agent', id);
  },
};
