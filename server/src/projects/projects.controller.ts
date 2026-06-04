import { Router, type Request, type Response, type NextFunction } from 'express';
import { CreateProjectSchema, UpdateProjectSchema, projectsService } from './projects.service.js';
import { buildBoundedContext } from '../bridge/context-window.js';
import { messagesRepo } from '../messages/messages.repo.js';
import { summariesRepo } from '../summaries/summaries.repo.js';

type IdParams = { id: string };

export const projectsRouter = Router();

projectsRouter.get('/', (req, res) => {
  res.json({ data: projectsService.list(req.userId!) });
});

projectsRouter.post('/', (req, res, next) => {
  try {
    const input = CreateProjectSchema.parse(req.body);
    res.status(201).json({ data: projectsService.create(input, req.userId!) });
  } catch (e) {
    next(e);
  }
});

projectsRouter.get('/:id', (req: Request<IdParams>, res, next) => {
  try {
    res.json({ data: projectsService.get(req.params.id, req.userId) });
  } catch (e) {
    next(e);
  }
});

projectsRouter.patch('/:id', (req: Request<IdParams>, res, next) => {
  try {
    const input = UpdateProjectSchema.parse(req.body);
    res.json({ data: projectsService.update(req.params.id, input, req.userId) });
  } catch (e) {
    next(e);
  }
});

projectsRouter.delete('/:id', (req: Request<IdParams>, res, next) => {
  try {
    projectsService.remove(req.params.id, req.userId);
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});

// 当前上下文用量预估（按项目设置的 budget）
projectsRouter.get(
  '/:id/context-usage',
  (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const project = projectsService.get(req.params.id);
      const messages = messagesRepo.listByProject(req.params.id, 1000).map((m) => ({
        senderName: m.senderName,
        content: m.content,
        createdAt: m.createdAt,
      }));
      const latestSummary = summariesRepo.latest(req.params.id);
      const summaryInput = latestSummary
        ? {
            summary: latestSummary.summary,
            messageIds: latestSummary.messageIds,
            tokenCount: latestSummary.tokenCount,
            keptMessages: latestSummary.keptMessages,
            createdAt: latestSummary.createdAt,
          }
        : null;
      const bounded = buildBoundedContext(
        messages,
        project.contextBudget,
        project.maxContextMessages,
        summaryInput,
      );
      res.json({
        data: {
          totalMessages: messages.length,
          kept: bounded.kept,
          omitted: bounded.omitted,
          usedTokens: bounded.usedTokens,
          budget: bounded.budget,
          truncated: bounded.truncated,
          fromSummary: bounded.fromSummary,
        },
      });
    } catch (e) {
      next(e);
    }
  },
);
