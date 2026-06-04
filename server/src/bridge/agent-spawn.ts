import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync, unlinkSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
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

type Interpreter = { command: string; prefixArgs: string[] };

const WINDOWS_INTERPRETERS: Record<string, Interpreter> = {
  '.ps1': { command: 'powershell.exe', prefixArgs: ['-NoProfile', '-File'] },
  '.bat': { command: 'cmd.exe', prefixArgs: ['/c'] },
  '.cmd': { command: 'cmd.exe', prefixArgs: ['/c'] },
  '.js':  { command: 'node',        prefixArgs: [] },
};

const POSIX_INTERPRETERS: Record<string, Interpreter> = {
  '.js': { command: 'node', prefixArgs: [] },
};

function findInPath(name: string): string | null {
  const matches = findAllInPath(name);
  return matches[0] ?? null;
}

function findAllInPath(name: string): string[] {
  try {
    const resolver = process.platform === 'win32' ? 'where' : 'which';
    const output = execFileSync(resolver, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return output
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && existsSync(s));
  } catch {}
  return [];
}

function wrapIfScript(filePath: string): { command: string; prefixArgs: string[]; useShell: boolean } {
  const scriptExts = process.platform === 'win32' ? WINDOWS_INTERPRETERS : POSIX_INTERPRETERS;
  const lower = filePath.toLowerCase();
  for (const [ext, interp] of Object.entries(scriptExts)) {
    if (lower.endsWith(ext)) {
      const resolvedInterp = findInPath(interp.command) ?? interp.command;
      return { command: resolvedInterp, prefixArgs: [...interp.prefixArgs, filePath], useShell: false };
    }
  }
  return { command: filePath, prefixArgs: [], useShell: false };
}

// When the `where` lookup only returns thin shim files (`.cmd`, `.bat`, `.ps1`,
// no-ext), look for the actual native binary that the shim is wrapping. We
// walk `node_modules/@<scope>/<pkg>/bin/` for a `<base>.exe` (npm package
// convention). Going through the shim is fine for most tools, but Claude
// Code's `.cmd` here triggers TRAE/OpenClaw's file-access sandbox (it checks
// paths like `C:\Users\PC\.claude\projects\...` and rejects them with exit 3
// before the process can do real work). Spawning `claude.exe` directly
// bypasses that and the CLI produces output normally.
function findRealBinaryBehindShim(shimPath: string): string | null {
  let shimStat;
  try {
    shimStat = statSync(shimPath);
  } catch {
    return null;
  }
  // Real binaries are large; shims are tiny (< 4 KB on Windows). If the
  // resolved file is already substantial, it's the real thing.
  if (shimStat.size >= 4096) return null;
  const dir = dirname(shimPath);
  const base = basename(shimPath).replace(/\.(cmd|bat|ps1|js)$/i, '');

  // Sibling binary in the same dir (e.g. `claude.exe` next to `claude.cmd`)
  for (const ext of ['.exe', '.com']) {
    const sib = join(dir, base + ext);
    try {
      if (statSync(sib).isFile() && statSync(sib).size >= 4096) return sib;
    } catch { /* not here */ }
  }

  // npm `node_modules/.bin/` shim
  for (const ext of ['.exe', '.cmd', '.bat', '.ps1', '']) {
    const bin = join(dir, 'node_modules', '.bin', base + ext);
    try {
      if (statSync(bin).isFile() && statSync(bin).size >= 4096) return bin;
    } catch { /* not here */ }
  }

  // npm scoped packages: walk `<dir>/node_modules/@<scope>/<pkg>/bin/`
  const nm = join(dir, 'node_modules');
  if (!existsSync(nm)) return null;
  let scopeEntries: string[] = [];
  try { scopeEntries = readdirSync(nm).filter((n) => n.startsWith('@')); } catch { return null; }
  for (const scope of scopeEntries) {
    const scopeDir = join(nm, scope);
    let pkgs: string[] = [];
    try { pkgs = readdirSync(scopeDir); } catch { continue; }
    for (const pkg of pkgs) {
      const binDir = join(scopeDir, pkg, 'bin');
      if (!existsSync(binDir)) continue;
      for (const ext of ['.exe', '.com', '.cmd', '.bat', '.ps1', '']) {
        const candidate = join(binDir, base + ext);
        try {
          if (statSync(candidate).isFile() && statSync(candidate).size >= 4096) {
            return candidate;
          }
        } catch { /* not here */ }
      }
    }
  }
  return null;
}

export function resolveExecutable(command: string): { command: string; prefixArgs: string[]; useShell: boolean } {
  // If the user gave a path that points at a known script type, run it through
  // its interpreter. Node's spawn with `shell: false` cannot execute .ps1/.bat
  // directly and throws EFTYPE (ERROR_BAD_EXE_FORMAT) on Windows.
  if (command.includes('\\') || command.includes('/') || command.includes('.')) {
    const wrapped = wrapIfScript(command);
    if (wrapped.prefixArgs.length > 0) {
      const real = findRealBinaryBehindShim(command);
      if (real) return { command: real, prefixArgs: [], useShell: false };
    }
    return wrapped;
  }
  // Bare name: search PATH. `where` may return multiple matches — for example
  // `claude` may resolve to both a no-extension shim and a `claude.cmd` wrapper
  // in the same directory. Prefer the real binary if we can find one, since
  // shim wrappers (especially in TRAE/OpenClaw environments) can trigger
  // unexpected sandbox restrictions on their own file access.
  const matches = findAllInPath(command);
  // First pass: look for any .exe in PATH and check if it's a real binary.
  for (const m of matches) {
    if (m.toLowerCase().endsWith('.exe') || m.toLowerCase().endsWith('.com')) {
      try {
        if (statSync(m).size >= 4096) return { command: m, prefixArgs: [], useShell: false };
      } catch { /* fall through */ }
    }
  }
  // Second pass: prefer script wrappers, but check if they're shims that
  // wrap a real binary we can use instead.
  for (const m of matches) {
    const r = wrapIfScript(m);
    if (r.prefixArgs.length > 0) {
      const real = findRealBinaryBehindShim(m);
      if (real) return { command: real, prefixArgs: [], useShell: false };
      return r;
    }
  }
  if (matches.length > 0) return { command: matches[0], prefixArgs: [], useShell: false };
  return { command, prefixArgs: [], useShell: true };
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

  const { command, prefixArgs, useShell } = resolveExecutable(agent.command);
  const finalArgs = [...prefixArgs, ...args];

  return { command, args: finalArgs, env, useShell, outputFile, promptFile, mcpSettingsDir };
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
