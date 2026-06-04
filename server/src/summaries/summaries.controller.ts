import { Router, type Request, type Response, type NextFunction } from 'express';
import { summariesService } from './summaries.service.js';

type ProjectParams = { projectId: string };

export const summariesRouter = Router({ mergeParams: true });

summariesRouter.get('/', (req: Request<ProjectParams>, res: Response, next: NextFunction) => {
  try {
    res.json({ data: summariesService.list(req.params.projectId) });
  } catch (e) {
    next(e);
  }
});

summariesRouter.get(
  '/latest',
  (req: Request<ProjectParams>, res: Response, next: NextFunction) => {
    try {
      res.json({ data: summariesService.latest(req.params.projectId) });
    } catch (e) {
      next(e);
    }
  },
);
