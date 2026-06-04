import { Router, type Request, type Response, type NextFunction } from 'express';
import { messagesService } from './messages.service.js';

type ProjectParams = { projectId: string };
type MessageParams = { projectId: string; messageId: string };

export const messagesRouter = Router({ mergeParams: true });

messagesRouter.get('/', (req: Request<ProjectParams>, res: Response, next: NextFunction) => {
  try {
    res.json({ data: messagesService.list(req.params.projectId, req.userId) });
  } catch (e) {
    next(e);
  }
});

messagesRouter.post('/', (req: Request<ProjectParams>, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ data: messagesService.send(req.params.projectId, req.body, req.userId) });
  } catch (e) {
    next(e);
  }
});

messagesRouter.delete(
  '/:messageId',
  (req: Request<MessageParams>, res: Response, next: NextFunction) => {
    try {
      const cancelled = messagesService.cancel(req.params.projectId, req.params.messageId);
      if (cancelled) {
        res.json({ data: { cancelled: true } });
      } else {
        res.json({ data: { cancelled: false, reason: 'not_running' } });
      }
    } catch (e) {
      next(e);
    }
  },
);

messagesRouter.get('/:messageId/thread', (req: Request<MessageParams>, res: Response, next: NextFunction) => {
  try {
    const thread = messagesService.getThread(req.params.messageId, req.userId);
    res.json({ data: thread });
  } catch (e) {
    next(e);
  }
});
