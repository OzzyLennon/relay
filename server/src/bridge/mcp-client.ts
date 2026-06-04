import { spawn, type ChildProcess } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { nanoid } from 'nanoid';
import { logger } from '../shared/logger.js';

export interface McpServerConfig {
  name: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpCallResult {
  content: Array<{ type: string; text: string }>;
  isError?: boolean;
}

export type McpSessionStatus = 'starting' | 'ready' | 'unhealthy' | 'dead';

export interface McpHealthInfo {
  key: string;
  agentId: string;
  serverName: string;
  command: string;
  status: McpSessionStatus;
  startedAt: number;
  lastCheckedAt: number;
  lastHealthyAt: number | null;
  lastError: string | null;
  toolCount: number;
  uptimeMs: number;
  pid: number | null;
}

class McpServerSession {
  private proc: ChildProcess | null = null;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private nextId = 1;
  private status: McpSessionStatus = 'starting';
  private startedAt = Date.now();
  private lastCheckedAt = Date.now();
  private lastHealthyAt: number | null = null;
  private lastError: string | null = null;
  private tools: McpTool[] = [];
  readyPromise: Promise<void>;
  healthPromise: Promise<McpHealthInfo> | null = null;

  constructor(
    public readonly key: string,
    public readonly agentId: string,
    private config: McpServerConfig,
  ) {
    this.readyPromise = this.init();
  }

  private async init(): Promise<void> {
    const { command, args = [], env = {} } = this.config;

    try {
      await new Promise<void>((resolve, reject) => {
        this.proc = spawn(command, args, {
          stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env, ...env },
          shell: process.platform === 'win32',
        });

        this.proc.on('error', (err) => {
          this.lastError = err.message;
          logger.error('mcp:spawn_error', { server: this.config.name, error: err.message });
          reject(err);
        });

        this.proc.on('close', (code) => {
          this.status = 'dead';
          logger.info('mcp:server_closed', { server: this.config.name, code, key: this.key });
          this.cleanup();
        });

        this.proc.stdout?.on('data', (data: Buffer) => {
          const lines = data.toString('utf8').split('\n').filter(Boolean);
          for (const line of lines) {
            try {
              const msg = JSON.parse(line);
              this.handleMessage(msg);
            } catch {
              logger.warn('mcp:invalid_json', { server: this.config.name, line: line.slice(0, 100) });
            }
          }
        });

        this.proc.stderr?.on('data', (data: Buffer) => {
          logger.warn('mcp:stderr', { server: this.config.name, stderr: data.toString('utf8').slice(0, 200) });
        });

        this.send({ jsonrpc: '2.0', id: this.nextId++, method: 'initialize', params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'relay', version: '0.1.0' },
        }}).then(
          () => {
            this.status = 'ready';
            this.lastHealthyAt = Date.now();
            resolve();
          },
          (err) => {
            this.status = 'unhealthy';
            this.lastError = err.message;
            reject(err);
          },
        );

        const timeout = setTimeout(() => {
          this.status = 'unhealthy';
          this.lastError = 'init timeout';
          reject(new Error(`MCP server ${this.config.name} init timeout`));
        }, 10000);

        this.onceReady().then(() => clearTimeout(timeout)).catch(() => clearTimeout(timeout));
      });
    } catch (err) {
      this.status = 'dead';
      this.lastError = (err as Error).message;
      throw err;
    }
  }

  private async onceReady(): Promise<void> {
    if (this.status === 'ready') return;
    await new Promise<void>((resolve) => {
      const check = () => {
        if (this.status === 'ready' || this.status === 'dead') { resolve(); return; }
        setTimeout(check, 100);
      };
      check();
    });
  }

  private handleMessage(msg: Record<string, unknown>): void {
    if (msg.id !== undefined) {
      const pending = this.pending.get(msg.id as number);
      if (pending) {
        this.pending.delete(msg.id as number);
        if (msg.error) {
          pending.reject(new Error(JSON.stringify(msg.error)));
        } else {
          if (this.status === 'starting' && msg.method === undefined) {
            this.status = 'ready';
            this.lastHealthyAt = Date.now();
          }
          pending.resolve(msg.result);
        }
      }
    }
    if (msg.method === 'notifications/initialized') {
      this.status = 'ready';
      this.lastHealthyAt = Date.now();
    }
  }

  private send(msg: Record<string, unknown>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.proc?.stdin || this.proc.stdin.destroyed) {
        reject(new Error('MCP session not available'));
        return;
      }
      this.proc.stdin.write(JSON.stringify(msg) + '\n', (err) => {
        if (err) reject(err);
        else {
          const id = msg.id as number;
          this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
          setTimeout(() => {
            if (this.pending.has(id)) {
              this.pending.delete(id);
              reject(new Error('MCP request timeout'));
            }
          }, 60000);
        }
      });
    });
  }

  async listTools(): Promise<McpTool[]> {
    await this.readyPromise;
    if (this.tools.length > 0) return this.tools;
    const result = await this.send({
      jsonrpc: '2.0', id: this.nextId++, method: 'tools/list', params: {},
    }) as { tools?: McpTool[] };
    this.tools = result.tools ?? [];
    return this.tools;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    await this.readyPromise;
    const result = await this.send({
      jsonrpc: '2.0', id: this.nextId++, method: 'tools/call', params: { name, arguments: args },
    }) as McpCallResult;
    return result;
  }

  async ping(): Promise<void> {
    if (this.status === 'dead') throw new Error('session dead');
    if (this.status === 'starting') {
      await Promise.race([
        this.readyPromise,
        new Promise<void>((_, reject) => setTimeout(() => reject(new Error('start timeout')), 5000)),
      ]);
      return;
    }
    await Promise.race([
      this.send({ jsonrpc: '2.0', id: this.nextId++, method: 'tools/list', params: {} }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('ping timeout')), 5000)),
    ]);
  }

  health(): McpHealthInfo {
    this.lastCheckedAt = Date.now();
    return {
      key: this.key,
      agentId: this.agentId,
      serverName: this.config.name,
      command: this.config.command,
      status: this.status,
      startedAt: this.startedAt,
      lastCheckedAt: this.lastCheckedAt,
      lastHealthyAt: this.lastHealthyAt,
      lastError: this.lastError,
      toolCount: this.tools.length,
      uptimeMs: this.lastCheckedAt - this.startedAt,
      pid: this.proc?.pid ?? null,
    };
  }

  cleanup(): void {
    for (const [, p] of this.pending) {
      p.reject(new Error('MCP session closed'));
    }
    this.pending.clear();
    if (this.proc && !this.proc.killed) {
      this.proc.kill('SIGTERM');
      setTimeout(() => { if (!this.proc?.killed) this.proc?.kill('SIGKILL'); }, 2000);
    }
    this.proc = null;
    this.status = 'dead';
  }
}

const sessions = new Map<string, McpServerSession>();
let healthCheckTimer: ReturnType<typeof setInterval> | null = null;

export const mcpClient = {
  async getSession(agentId: string, servers: McpServerConfig[]): Promise<McpServerSession[]> {
    const result: McpServerSession[] = [];
    for (const cfg of servers) {
      const key = `${agentId}:${cfg.name}`;
      const existing = sessions.get(key);
      if (existing && existing.health().status !== 'dead') {
        result.push(existing);
        continue;
      }
      if (existing) {
        existing.cleanup();
        sessions.delete(key);
      }
      try {
        const session = new McpServerSession(key, agentId, cfg);
        await session.readyPromise;
        sessions.set(key, session);
        result.push(session);
      } catch (err) {
        logger.error('mcp:server_start_failed', { server: cfg.name, agentId, error: (err as Error).message });
      }
    }
    return result;
  },

  async buildMcpSettingsFile(servers: McpServerConfig[]): Promise<string> {
    const mcpDir = join(tmpdir(), `mcp-hub-${nanoid(6)}`);
    mkdirSync(mcpDir, { recursive: true });
    const configPath = join(mcpDir, 'settings.json');
    const settings = servers.map((s) => ({
      name: s.name,
      command: s.command,
      args: s.args ?? [],
      env: s.env ?? {},
    }));
    writeFileSync(configPath, JSON.stringify({ mcpServers: settings }, null, 2));
    return configPath;
  },

  listAll(): McpHealthInfo[] {
    return Array.from(sessions.values()).map((s) => s.health());
  },

  getByAgent(agentId: string): McpHealthInfo[] {
    return Array.from(sessions.values())
      .filter((s) => s.health().agentId === agentId)
      .map((s) => s.health());
  },

  poolStats(): { total: number; ready: number; starting: number; unhealthy: number; dead: number } {
    const all = Array.from(sessions.values()).map((s) => s.health().status);
    return {
      total: all.length,
      ready: all.filter((s) => s === 'ready').length,
      starting: all.filter((s) => s === 'starting').length,
      unhealthy: all.filter((s) => s === 'unhealthy').length,
      dead: all.filter((s) => s === 'dead').length,
    };
  },

  async pingAll(): Promise<{ healthy: number; failed: number; results: Array<{ key: string; ok: boolean; error?: string }> }> {
    let healthy = 0;
    let failed = 0;
    const results: Array<{ key: string; ok: boolean; error?: string }> = [];
    await Promise.all(Array.from(sessions.values()).map(async (s) => {
      try {
        await s.ping();
        healthy++;
        results.push({ key: s.key, ok: true });
      } catch (err) {
        failed++;
        results.push({ key: s.key, ok: false, error: (err as Error).message });
      }
    }));
    return { healthy, failed, results };
  },

  startHealthChecks(intervalMs = 30_000): void {
    if (healthCheckTimer) return;
    healthCheckTimer = setInterval(() => {
      if (sessions.size === 0) return;
      mcpClient.pingAll().then((r) => {
        if (r.failed > 0) {
          logger.warn('mcp:health_check_failures', { failed: r.failed, total: r.healthy + r.failed });
        } else {
          logger.debug('mcp:health_check_ok', { healthy: r.healthy });
        }
      }).catch((err) => {
        logger.error('mcp:health_check_error', { error: (err as Error).message });
      });
    }, intervalMs);
    healthCheckTimer.unref?.();
    logger.info('mcp:health_checks_started', { intervalMs });
  },

  stopHealthChecks(): void {
    if (healthCheckTimer) {
      clearInterval(healthCheckTimer);
      healthCheckTimer = null;
      logger.info('mcp:health_checks_stopped');
    }
  },

  closeAgentSessions(agentId: string): void {
    for (const [key, session] of sessions.entries()) {
      if (key.startsWith(`${agentId}:`)) {
        session.cleanup();
        sessions.delete(key);
      }
    }
  },

  closeAll(): void {
    mcpClient.stopHealthChecks();
    for (const session of sessions.values()) session.cleanup();
    sessions.clear();
  },
};
