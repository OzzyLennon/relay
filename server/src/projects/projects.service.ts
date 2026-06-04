import { z } from 'zod';
import { NotFoundError, ForbiddenError, ValidationError } from '../shared/errors.js';
import { projectsRepo, type Project } from './projects.repo.js';

export const CreateProjectSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
});

export const UpdateProjectSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(2000).optional(),
  contextBudget: z.number().int().min(128).max(1_000_000).optional(),
  maxContextMessages: z.number().int().min(1).max(500).optional(),
  summarizeTrigger: z.number().min(0).max(1).optional(),
  timeoutSeconds: z.number().int().min(5).max(600).optional(),
  maxRetries: z.number().int().min(0).max(5).optional(),
  enableProjectContext: z.boolean().optional(),
});

export const projectsService = {
  list: (userId: string) => projectsRepo.listByUser(userId),
  get: (id: string, userId?: string): Project => {
    const p = projectsRepo.get(id);
    if (!p) throw new NotFoundError('Project', id);
    if (userId && p.userId && p.userId !== userId) throw new ForbiddenError();
    return p;
  },
  create: (input: z.infer<typeof CreateProjectSchema>, userId: string) =>
    projectsRepo.create(input, userId),
  update: (id: string, input: z.infer<typeof UpdateProjectSchema>, userId?: string) => {
    const parsed = UpdateProjectSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError(parsed.error.flatten());
    const existing = projectsRepo.get(id);
    if (!existing) throw new NotFoundError('Project', id);
    if (userId && existing.userId && existing.userId !== userId) throw new ForbiddenError();
    const p = projectsRepo.update(id, parsed.data);
    if (!p) throw new NotFoundError('Project', id);
    return p;
  },
  remove: (id: string, userId?: string) => {
    const existing = projectsRepo.get(id);
    if (!existing) throw new NotFoundError('Project', id);
    if (userId && existing.userId && existing.userId !== userId) throw new ForbiddenError();
    const ok = projectsRepo.delete(id);
    if (!ok) throw new NotFoundError('Project', id);
  },
};
