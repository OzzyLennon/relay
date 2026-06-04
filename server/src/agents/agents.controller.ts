import { Router, type Request, type Response, type NextFunction } from 'express';
import { agentsService } from './agents.service.js';
import { agentHealth } from '../bridge/agent-health.js';

type ProjectParams = { projectId: string };
type AgentParams = { projectId: string; agentId: string };

export const agentsRouter = Router({ mergeParams: true });

agentsRouter.get('/', (req: Request<ProjectParams>, res: Response, next: NextFunction) => {
  try {
    res.json({ data: agentsService.listByProject(req.params.projectId, req.userId) });
  } catch (e) {
    next(e);
  }
});

agentsRouter.get('/health', (req: Request<ProjectParams>, res: Response) => {
  const healthEntries = agentHealth.getAll(req.params.projectId);
  res.json({ data: healthEntries });
});

agentsRouter.post('/', (req: Request<ProjectParams>, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({
      data: agentsService.create(req.params.projectId, req.body, req.userId!),
    });
  } catch (e) {
    next(e);
  }
});

agentsRouter.patch(
  '/:agentId',
  (req: Request<AgentParams>, res: Response, next: NextFunction) => {
    try {
      res.json({
        data: agentsService.update(req.params.agentId, req.body, req.userId),
      });
    } catch (e) {
      next(e);
    }
  },
);

agentsRouter.delete(
  '/:agentId',
  (req: Request<AgentParams>, res: Response, next: NextFunction) => {
    try {
      agentsService.remove(req.params.agentId, req.userId);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  },
);
