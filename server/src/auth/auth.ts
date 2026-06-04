import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getDb, saveDb } from '../db.js';
import { nanoid } from 'nanoid';
import { z } from 'zod';

const JWT_SECRET = process.env.JWT_SECRET ?? 'hub-dev-secret-change-in-production';
const JWT_EXPIRES_IN = '7d';

export const RegisterSchema = z.object({
  username: z.string().min(2).max(32).regex(/^[a-zA-Z0-9_]+$/),
  password: z.string().min(6).max(128),
});

export const LoginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export interface User {
  id: string;
  username: string;
  passwordHash: string;
  createdAt: number;
}

export interface JwtPayload {
  userId: string;
  username: string;
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export function generateToken(payload: JwtPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, JWT_SECRET) as JwtPayload;
}

function rowToUser(values: unknown[]): User {
  return {
    id: values[0] as string,
    username: values[1] as string,
    passwordHash: values[2] as string,
    createdAt: values[3] as number,
  };
}

export const usersRepo = {
  create(input: { username: string; password: string }): User {
    const db = getDb();
    const id = nanoid(12);
    const passwordHash = hashPassword(input.password);
    const now = Date.now();
    db.run(
      'INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)',
      [id, input.username, passwordHash, now],
    );
    saveDb();
    return { id, username: input.username, passwordHash, createdAt: now };
  },

  getByUsername(username: string): User | null {
    const db = getDb();
    const results = db.exec(
      'SELECT id, username, password_hash, created_at FROM users WHERE username = ? COLLATE NOCASE',
      [username],
    );
    const rows = results[0]?.values as unknown[][] | undefined;
    if (!rows || rows.length === 0) return null;
    return rowToUser(rows[0]);
  },

  getById(id: string): User | null {
    const db = getDb();
    const results = db.exec(
      'SELECT id, username, password_hash, created_at FROM users WHERE id = ?',
      [id],
    );
    const rows = results[0]?.values as unknown[][] | undefined;
    if (!rows || rows.length === 0) return null;
    return rowToUser(rows[0]);
  },

  exists(username: string): boolean {
    const db = getDb();
    const results = db.exec(
      'SELECT 1 FROM users WHERE username = ? COLLATE NOCASE',
      [username],
    );
    return (results[0]?.values?.length ?? 0) > 0;
  },
};
