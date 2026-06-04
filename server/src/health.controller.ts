import { Router } from 'express';
import { getDb } from './db.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

healthRouter.get('/ready', (_req, res) => {
  try {
    getDb().exec('SELECT 1');
    res.json({ status: 'ok', checks: { database: 'ok' } });
  } catch (e) {
    res.status(503).json({ status: 'degraded', error: (e as Error).message });
  }
});
