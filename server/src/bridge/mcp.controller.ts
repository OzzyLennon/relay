import { Router, type Request, type Response, type NextFunction } from 'express';
import { mcpClient } from './mcp-client.js';

export const mcpRouter = Router();

mcpRouter.get('/health', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const fresh = req.query.fresh === '1' || req.query.fresh === 'true';
    const agentId = typeof req.query.agentId === 'string' ? req.query.agentId : undefined;

    let ping: Awaited<ReturnType<typeof mcpClient.pingAll>> | null = null;
    if (fresh) {
      ping = await mcpClient.pingAll();
    }

    const sessions = agentId ? mcpClient.getByAgent(agentId) : mcpClient.listAll();
    const stats = mcpClient.poolStats();

    res.json({
      data: {
        stats,
        sessions,
        ping,
        timestamp: Date.now(),
      },
    });
  } catch (e) {
    next(e);
  }
});

mcpRouter.post('/health/ping', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await mcpClient.pingAll();
    res.json({ data: result });
  } catch (e) {
    next(e);
  }
});
