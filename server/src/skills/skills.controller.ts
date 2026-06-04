import { Router, type Request, type Response, type NextFunction } from 'express';
import { skillsService } from './skills.service.js';

export const skillsRouter = Router();

skillsRouter.get('/', (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const data = projectId ? skillsService.listForProject(projectId) : skillsService.list();
    res.json({ data });
  } catch (e) {
    next(e);
  }
});

skillsRouter.get('/:skillId', (req: Request, res: Response, next: NextFunction) => {
  try {
    const skill = skillsService.get(req.params.skillId);
    if (!skill) { res.status(404).json({ error: 'Skill not found' }); return; }
    res.json({ data: skill });
  } catch (e) {
    next(e);
  }
});

skillsRouter.post('/', (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = req.body as Record<string, unknown>;
    const projectId = typeof body.projectId === 'string' ? body.projectId : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const description = typeof body.description === 'string' ? body.description : '';
    const category = typeof body.category === 'string' ? body.category : 'general';
    const systemPrompt = typeof body.systemPrompt === 'string' ? body.systemPrompt : '';
    const argsTemplate = Array.isArray(body.argsTemplate)
      ? (body.argsTemplate as unknown[]).filter((x): x is string => typeof x === 'string')
      : [];
    const icon = typeof body.icon === 'string' ? body.icon : '🛠';
    const createdBy = typeof body.createdBy === 'string' ? body.createdBy : undefined;
    if (!projectId) { res.status(400).json({ error: 'projectId is required' }); return; }
    if (!name) { res.status(400).json({ error: 'name is required' }); return; }
    if (!systemPrompt) { res.status(400).json({ error: 'systemPrompt is required' }); return; }
    const skill = skillsService.create({
      name, description, category, systemPrompt, argsTemplate, icon, projectId, createdBy,
    });
    res.status(201).json({ data: skill });
  } catch (e) {
    if ((e as Error).message?.includes('UNIQUE')) {
      res.status(409).json({ error: 'A skill with this name already exists' });
      return;
    }
    next(e);
  }
});

skillsRouter.put('/:skillId', (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = req.body as Record<string, unknown>;
    const fields: Parameters<typeof skillsService.update>[1] = {};
    if (typeof body.name === 'string') fields.name = body.name;
    if (typeof body.description === 'string') fields.description = body.description;
    if (typeof body.category === 'string') fields.category = body.category;
    if (typeof body.systemPrompt === 'string') fields.systemPrompt = body.systemPrompt;
    if (Array.isArray(body.argsTemplate)) {
      fields.argsTemplate = (body.argsTemplate as unknown[]).filter((x): x is string => typeof x === 'string');
    }
    if (typeof body.icon === 'string') fields.icon = body.icon;
    const updated = skillsService.update(req.params.skillId, fields);
    if (!updated) { res.status(404).json({ error: 'Skill not found' }); return; }
    res.json({ data: updated });
  } catch (e) {
    const msg = (e as Error).message ?? '';
    if (msg.includes('built-in')) { res.status(403).json({ error: msg }); return; }
    if (msg.includes('UNIQUE')) { res.status(409).json({ error: 'A skill with this name already exists' }); return; }
    next(e);
  }
});

skillsRouter.delete('/:skillId', (req: Request, res: Response, next: NextFunction) => {
  try {
    const ok = skillsService.delete(req.params.skillId);
    if (!ok) { res.status(404).json({ error: 'Skill not found' }); return; }
    res.status(204).end();
  } catch (e) {
    const msg = (e as Error).message ?? '';
    if (msg.includes('built-in')) { res.status(403).json({ error: msg }); return; }
    next(e);
  }
});
