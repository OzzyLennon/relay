const TOKEN_KEY = 'relay.auth.token';
const USER_KEY = 'relay.auth.user';

export interface AuthUser {
  userId: string;
  username: string;
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // localStorage may be disabled (privacy mode); best-effort only
  }
}

function safeRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function getStoredToken(): string | null {
  return safeGet(TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
  const raw = safeGet(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

function randomId(len: number): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < len; i++) {
    s += chars[Math.floor(Math.random() * chars.length)];
  }
  return s;
}

let bootstrapPromise: Promise<AuthUser> | null = null;

export function bootstrapAuth(): Promise<AuthUser> {
  if (bootstrapPromise) return bootstrapPromise;

  const existingToken = getStoredToken();
  const existingUser = getStoredUser();
  if (existingToken && existingUser) {
    bootstrapPromise = Promise.resolve(existingUser);
    return bootstrapPromise;
  }

  bootstrapPromise = (async () => {
    const username = `relay_${randomId(12)}`;
    const password = randomId(20);
    const res = await fetch('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Auth bootstrap failed: HTTP ${res.status} ${detail}`);
    }
    const json = await res.json();
    const data = json.data as { userId: string; username: string; token: string };
    safeSet(TOKEN_KEY, data.token);
    safeSet(USER_KEY, JSON.stringify({ userId: data.userId, username: data.username }));
    return { userId: data.userId, username: data.username };
  })();

  return bootstrapPromise;
}

export function clearAuth(): void {
  safeRemove(TOKEN_KEY);
  safeRemove(USER_KEY);
  bootstrapPromise = null;
}
