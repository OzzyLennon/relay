import { Router } from 'express';
import { usersRepo, RegisterSchema, LoginSchema, generateToken, verifyPassword } from './auth.js';

export function createAuthRouter(): Router {
  const router = Router();

  router.post('/register', (req, res, next) => {
    try {
      const parsed = RegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
        return;
      }
      const { username, password } = parsed.data;

      if (usersRepo.exists(username)) {
        res.status(409).json({ error: 'Username already taken' });
        return;
      }

      const user = usersRepo.create({ username, password });
      const token = generateToken({ userId: user.id, username: user.username });

      res.status(201).json({
        data: {
          userId: user.id,
          username: user.username,
          token,
        },
      });
    } catch (e) {
      next(e);
    }
  });

  router.post('/login', (req, res, next) => {
    try {
      const parsed = LoginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input' });
        return;
      }
      const { username, password } = parsed.data;

      const user = usersRepo.getByUsername(username);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        res.status(401).json({ error: 'Invalid username or password' });
        return;
      }

      const token = generateToken({ userId: user.id, username: user.username });

      res.json({
        data: {
          userId: user.id,
          username: user.username,
          token,
        },
      });
    } catch (e) {
      next(e);
    }
  });

  return router;
}
