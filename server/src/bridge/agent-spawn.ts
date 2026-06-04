import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync, unlinkSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { nanoid } from 'nanoid';
import type { Agent } from '../agents/agents.repo.js';
import { mcpClient, type McpServerConfig } from './mcp-client.js';
import { logger } from '../shared/logger.js';

const ORPHAN_MAX_AGE_MS = 60 * 60 * 1000;
const TMP_PREFIX_PATTERN = /^(hub-prompt|hub-output|hub-agent|mcp-hub)-/;

export interface SpawnPlan {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  useShell: boolean;
  outputFile: string;
  promptFile: string;
  mcpSettingsDir: string | null;
}

export interface GoalContext {
  goalId: string;
  round: number;
  maxRounds: number;
}

export function resolveExecutable(command: string): { command: string; useShell: boolean } {
  if (command.includes('\\') || command.includes('/') || command.includes('.')) {
    return { command, useShell: false };
  }
  try {
    const resolver = process.platform === 'win32' ? 'where' : 'which';
    const output = execFileSync(resolver, [command], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const firstMatch = output.split(/\r?\n/)[0]?.trim();
    if (firstMatch && existsSync(firstMatch)) {
      return { command: firstMatch, useShell: false };
    }
  } catch {}
  return { command, useShell: true };
}

export async function prepareSpawnPlan(
  agent: Pick<Agent, 'id' | 'command' | 'argsTemplate' | 'kind'>,
  opts: { prompt: string; mcpServers?: McpServerConfig[]; goalContext?: GoalContext },
): Promise<SpawnPlan> {
  const promptFile = join(tmpdir(), `hub-prompt-${nanoid(8)}.txt`);
  const outputFile = join(tmpdir(), `hub-output-${nanoid(8)}.txt`);
  writeFileSync(promptFile, opts.prompt, 'utf8');

  const args = agent.argsTemplate.map((a) => a.replace(/\{prompt\}/g, opts.prompt));

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HUB_AGENT_PROMPT_FILE: promptFile,
    HUB_AGENT_OUTPUT_FILE: outputFile,
  };

  if (opts.goalContext) {
    env.HUB_GOAL_ID = opts.goalContext.goalId;
    env.HUB_GOAL_ROUND = String(opts.goalContext.round);
    env.HUB_GOAL_MAX_ROUNDS = String(opts.goalContext.maxRounds);
  }

  let mcpSettingsDir: string | null = null;
  if (opts.mcpServers && opts.mcpServers.length > 0) {
    try {
      const settingsPath = await mcpClient.buildMcpSettingsFile(opts.mcpServers);
      mcpSettingsDir = settingsPath.replace(/[\\/]settings\.json$/, '');
      if (agent.kind === 'claude-code') {
        env.CLAUDE_MCP_SETTINGS_PATH = settingsPath;
      } else {
        env.MCP_SETTINGS_PATH = settingsPath;
      }
      logger.info('agent:mcp_configured', { agentId: agent.id, servers: opts.mcpServers.map((s) => s.name) });
    } catch (err) {
      logger.warn('agent:mcp_config_failed', { agentId: agent.id, error: (err as Error).message });
    }
  }

  const { command, useShell } = resolveExecutable(agent.command);

  return { command, args, env, useShell, outputFile, promptFile, mcpSettingsDir };
}

export function cleanupSpawnPlan(plan: SpawnPlan): void {
  try { unlinkSync(plan.promptFile); } catch {}
  try { unlinkSync(plan.outputFile); } catch {}
  if (plan.mcpSettingsDir) {
    try { rmSync(plan.mcpSettingsDir, { recursive: true, force: true }); } catch {}
  }
}

export function cleanupOrphanedFiles(): { cleaned: number; errors: number } {
  let cleaned = 0;
  let errors = 0;
  try {
    const files = readdirSync(tmpdir());
    const now = Date.now();
    for (const f of files) {
      if (!TMP_PREFIX_PATTERN.test(f)) continue;
      try {
        const stat = statSync(join(tmpdir(), f));
        if (now - stat.mtimeMs > ORPHAN_MAX_AGE_MS) {
          rmSync(join(tmpdir(), f), { recursive: true, force: true });
          cleaned++;
        }
      } catch { errors++; }
    }
  } catch { errors++; }
  return { cleaned, errors };
}
