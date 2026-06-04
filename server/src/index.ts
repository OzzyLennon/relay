import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { config } from './config.js';
import { requestId, requestLogger, errorHandler } from './shared/middleware.js';
import { logger } from './shared/logger.js';
import { healthRouter } from './health.controller.js';
import { projectsRouter } from './projects/projects.controller.js';
import { agentsRouter } from './agents/agents.controller.js';
import { messagesRouter } from './messages/messages.controller.js';
import { streamRouter } from './stream/stream.controller.js';
import { presetsRouter } from './bridge/presets.controller.js';
import { mcpRouter } from './bridge/mcp.controller.js';
import { mcpClient } from './bridge/mcp-client.js';
import { summariesRouter } from './summaries/summaries.controller.js';
import { dispatchMentions } from './bridge/mention-router.js';
import { classifyTask, recommendAgents } from './bridge/task-classifier.js';
import { sessionManager } from './bridge/session-manager.js';
import { agentsRepo } from './agents/agents.repo.js';
import { initDb, getDb, saveDb, closeDb } from './db.js';
import { createAuthRouter } from './auth/auth.routes.js';
import { verifyToken } from './auth/auth.js';
import { goalsRouter } from './goals/goals.controller.js';
import { initGoalLoops } from './goals/goal-loop.js';
import { skillsRouter } from './skills/skills.controller.js';
import { cleanupOrphanedFiles } from './bridge/agent-spawn.js';

const ANONYMOUS_USER_ID = 'anonymous';

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

function authMiddleware(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header' });
    return;
  }
  const token = authHeader.slice(7);
  try {
    const payload = verifyToken(token);
    req.userId = payload.userId;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function ensureAnonymousUser(): void {
  const db = getDb();
  const results = db.exec('SELECT 1 FROM users WHERE id = ?', [ANONYMOUS_USER_ID]);
  if ((results[0]?.values?.length ?? 0) === 0) {
    db.run(
      `INSERT INTO users (id, username, password_hash, created_at)
       VALUES (?, '__anonymous__', '__anonymous_hash__', ?)`,
      [ANONYMOUS_USER_ID, Date.now()],
    );
    saveDb();
    logger.info('auth:created_anonymous_user', { id: ANONYMOUS_USER_ID });
  }
}

const app = express();

app.use(requestId);
app.use(requestLogger);
app.use(
  cors({
    origin: config.corsOrigin.split(',').map((s) => s.trim()),
    credentials: true,
  }),
);
app.use(express.json({ limit: '1mb' }));

app.use(healthRouter);
app.use(presetsRouter);
app.use('/api/skills', skillsRouter);
app.use('/auth', createAuthRouter());
app.use('/api/projects', authMiddleware, projectsRouter);
app.use('/api/projects/:projectId/agents', authMiddleware, agentsRouter);
app.use('/api/projects/:projectId/messages', authMiddleware, messagesRouter);
app.use('/api/projects/:projectId/summaries', authMiddleware, summariesRouter);
app.use('/api/projects/:projectId/goals', authMiddleware, goalsRouter);
app.use(streamRouter);
app.use('/api/mcp', authMiddleware, mcpRouter);

app.get('/api/projects/:projectId/classify', authMiddleware, (req, res, next) => {
  try {
    const { projectId } = req.params;
    const { content } = req.query as { content?: string };
    if (!content) {
      res.json({ data: { type: null, reason: 'no content', recommendedAgents: [] } });
      return;
    }
    const agents = agentsRepo.listByProject(projectId);
    const classification = classifyTask(content);
    const recommended = recommendAgents(
      content,
      agents.map((a) => ({ name: a.name, type: a.type })),
    );
    res.json({
      data: {
        ...classification,
        recommendedAgents: recommended,
      },
    });
  } catch (e) {
    next(e);
  }
});

app.get('/api/projects/:projectId/sessions', authMiddleware, (req, res) => {
  const { projectId } = req.params;
  const sessions = sessionManager.listByProject(projectId);
  res.json({ data: sessions });
});

app.delete('/api/projects/:projectId/sessions/:sessionId', authMiddleware, (req, res) => {
  const { projectId, sessionId } = req.params;
  const session = sessionManager.get(sessionId);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  const cleared = sessionManager.clear(projectId, session.agentId);
  if (!cleared) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  const updated = sessionManager.get(sessionId);
  res.json({ data: updated });
});

app.delete('/api/projects/:projectId/sessions', authMiddleware, (req, res) => {
  const { projectId } = req.params;
  const count = sessionManager.clearAll(projectId);
  res.json({ data: { cleared: count } });
});

app.use(errorHandler);

async function main() {
  await initDb();
  ensureAnonymousUser();
  const orphanStats = cleanupOrphanedFiles();
  if (orphanStats.cleaned > 0 || orphanStats.errors > 0) {
    logger.info('spawn:orphan_cleanup', orphanStats);
  }
  initGoalLoops();
  mcpClient.startHealthChecks(30_000);
  const server = app.listen(config.port, () => {
    logger.info('server:listening', { port: config.port, cors: config.corsOrigin });
  });

  async function shutdown(signal: string) {
    logger.info('server:shutdown', { signal });
    server.close();
    mcpClient.closeAll();
    await saveDb();
    await closeDb();
    process.exit(0);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error('server:startup_error', { error: String(err) });
  process.exit(1);
});

export type App = typeof app;
