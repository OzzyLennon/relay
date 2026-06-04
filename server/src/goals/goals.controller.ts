import { Router, type Request, type Response, type NextFunction } from 'express';
import { goalsService } from './goals.service.js';

type ProjectParams = { projectId: string };
type GoalParams = { projectId: string; goalId: string };

export const goalsRouter = Router({ mergeParams: true });

goalsRouter.get('/', (req: Request<ProjectParams>, res: Response, next: NextFunction) => {
  try {
    res.json({ data: goalsService.list(req.params.projectId, req.userId) });
  } catch (e) {
    next(e);
  }
});

goalsRouter.post('/', (req: Request<ProjectParams>, res: Response, next: NextFunction) => {
  try {
    const goal = goalsService.create(req.params.projectId, req.body, req.userId!);
    res.status(201).json({ data: goal });
  } catch (e) {
    next(e);
  }
});

goalsRouter.get('/:goalId', (req: Request<GoalParams>, res: Response, next: NextFunction) => {
  try {
    res.json({ data: goalsService.get(req.params.goalId, req.userId) });
  } catch (e) {
    next(e);
  }
});

goalsRouter.post('/:goalId/start', (req: Request<GoalParams>, res: Response, next: NextFunction) => {
  try {
    res.json({ data: goalsService.start(req.params.goalId, req.userId) });
  } catch (e) {
    next(e);
  }
});

goalsRouter.post('/:goalId/pause', (req: Request<GoalParams>, res: Response, next: NextFunction) => {
  try {
    res.json({ data: goalsService.pause(req.params.goalId, req.userId) });
  } catch (e) {
    next(e);
  }
});

goalsRouter.post('/:goalId/cancel', (req: Request<GoalParams>, res: Response, next: NextFunction) => {
  try {
    res.json({ data: goalsService.cancel(req.params.goalId, req.userId) });
  } catch (e) {
    next(e);
  }
});

goalsRouter.delete('/:goalId', (req: Request<GoalParams>, res: Response, next: NextFunction) => {
  try {
    goalsService.remove(req.params.goalId, req.userId);
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});
