import { NotFoundError } from '../shared/errors.js';
import { projectsRepo } from '../projects/projects.repo.js';
import { summariesRepo, type Summary } from './summaries.repo.js';

export const summariesService = {
  list(projectId: string): Summary[] {
    if (!projectsRepo.get(projectId)) throw new NotFoundError('Project', projectId);
    return summariesRepo.listByProject(projectId);
  },

  latest(projectId: string): Summary | null {
    if (!projectsRepo.get(projectId)) throw new NotFoundError('Project', projectId);
    return summariesRepo.latest(projectId);
  },
};
