import 'dotenv/config';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const SERVER_ROOT = resolve(__dirname, '..');

function localEnv(key: string, fallback: string): string {
  const localPath = resolve(SERVER_ROOT, '.env.local');
  if (existsSync(localPath)) {
    const content = readFileSync(localPath, 'utf8');
    const match = content.match(new RegExp(`^${key}=(.+)$`, 'm'));
    if (match) return match[1].trim();
  }
  return process.env[key] ?? fallback;
}

const rawDbPath = localEnv('DB_PATH', './data/hub.db');
const resolvedDbPath = resolve(SERVER_ROOT, rawDbPath);

export const config = {
  port: parseInt(localEnv('PORT', '4000'), 10),
  dbPath: resolvedDbPath,
  corsOrigin: localEnv('CORS_ORIGIN', 'http://localhost:5173'),
  logLevel: localEnv('LOG_LEVEL', 'info'),
} as const;

export type AppConfig = typeof config;
