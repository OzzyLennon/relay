import { Router, type Request, type Response, type NextFunction } from 'express';
import { projectBus, type StreamEvent } from './sse.js';
import { verifyToken } from '../auth/auth.js';
import { projectsRepo } from '../projects/projects.repo.js';

function authMiddleware(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token: string | undefined;
  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.slice(7);
  } else if (typeof req.query.token === 'string' && req.query.token.length > 0) {
    // EventSource cannot set custom headers, so we also accept the JWT
    // via the `?token=` query parameter for SSE endpoints. The query string
    // is not echoed back in the request log (`req.path` only).
    token = req.query.token;
  }
  if (!token) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  try {
    const payload = verifyToken(token);
    req.userId = payload.userId;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

export const streamRouter = Router();

streamRouter.get('/projects/:projectId/stream', authMiddleware, (req: Request, res: Response) => {
  const projectId = req.params.projectId;
  const project = projectsRepo.get(projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  if (req.userId && project.userId && project.userId !== req.userId) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`retry: 3000\n\n`);

  const send = (event: StreamEvent) => {
    res.write(`event: ${event.type}\n`);
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  send({ type: 'ping', projectId });

  const unsubscribe = projectBus.subscribe(projectId, send);

  const heartbeat = setInterval(() => {
    send({ type: 'ping', projectId });
  }, 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});
