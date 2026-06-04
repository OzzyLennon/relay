import { Router } from 'express';
import { listPresets } from './agent-presets.js';

export const presetsRouter = Router();

presetsRouter.get('/agents/presets', (_req, res) => {
  res.json({ data: listPresets() });
});
