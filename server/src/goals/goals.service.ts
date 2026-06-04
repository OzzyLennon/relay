import { z } from 'zod';
import { NotFoundError, ForbiddenError, ConflictError } from '../shared/errors.js';
import { goalsRepo, type Goal } from './goals.repo.js';
import { agentsRepo } from '../agents/agents.repo.js';
import { projectsRepo } from '../projects/projects.repo.js';
import { startGoalLoop, resumeGoalLoop, stopGoalLoopFn } from './goal-loop.js';

export const CreateGoalSchema = z.object({
  agentId: z.string().min(1),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(5000),
  maxRounds: z.number().int().min(1).max(100).optional(),
});

export const goalsService = {
  list(projectId: string, userId?: string): Goal[] {
    const project = projectsRepo.get(projectId);
    if (!project) throw new NotFoundError('Project', projectId);
    if (userId && project.userId && project.userId !== userId) throw new ForbiddenError();
    return goalsRepo.listByProject(projectId);
  },

  get(id: string, userId?: string): Goal {
    const goal = goalsRepo.get(id);
    if (!goal) throw new NotFoundError('Goal', id);
    const project = projectsRepo.get(goal.projectId);
    if (!project) throw new NotFoundError('Project', goal.projectId);
    if (userId && project.userId && project.userId !== userId) throw new ForbiddenError();
    return goal;
  },

  create(projectId: string, raw: unknown, userId: string): Goal {
    const project = projectsRepo.get(projectId);
    if (!project) throw new NotFoundError('Project', projectId);
    if (project.userId && project.userId !== userId) throw new ForbiddenError();
    const parsed = CreateGoalSchema.safeParse(raw);
    if (!parsed.success) throw new Error('Invalid input');
    const agent = agentsRepo.get(parsed.data.agentId);
    if (!agent) throw new NotFoundError('Agent', parsed.data.agentId);
    if (agent.projectId !== projectId) throw new Error('Agent does not belong to this project');
    return goalsRepo.create({
      projectId,
      agentId: parsed.data.agentId,
      userId,
      title: parsed.data.title,
      description: parsed.data.description,
      maxRounds: parsed.data.maxRounds,
    });
  },

  start(id: string, userId?: string): Goal {
    const goal = this.get(id, userId);
    if (goal.status !== 'pending' && goal.status !== 'paused') {
      throw new ConflictError(`Goal cannot start in '${goal.status}' status`);
    }
    const updated = goalsRepo.update(id, { status: 'running' });
    if (!updated) throw new NotFoundError('Goal', id);
    resumeGoalLoop(updated);
    return updated;
  },

  pause(id: string, userId?: string): Goal {
    const goal = this.get(id, userId);
    if (goal.status !== 'running') {
      throw new ConflictError(`Goal cannot pause in '${goal.status}' status`);
    }
    stopGoalLoopFn(id);
    const updated = goalsRepo.update(id, { status: 'paused' });
    if (!updated) throw new NotFoundError('Goal', id);
    return updated;
  },

  cancel(id: string, userId?: string): Goal {
    const goal = this.get(id, userId);
    stopGoalLoopFn(id);
    const updated = goalsRepo.update(id, { status: 'cancelled' });
    if (!updated) throw new NotFoundError('Goal', id);
    return updated;
  },

  remove(id: string, userId?: string): void {
    const goal = this.get(id, userId);
    stopGoalLoopFn(id);
    goalsRepo.delete(id);
  },
};
