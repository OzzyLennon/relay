import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { existsSync, readFileSync } from 'node:fs';
import type { Agent } from '../agents/agents.repo.js';
import { logger } from '../shared/logger.js';
import { abortRegistry } from './abort-registry.js';
import { prepareSpawnPlan, cleanupSpawnPlan, type SpawnPlan, type GoalContext } from './agent-spawn.js';
import type { McpServerConfig } from './mcp-client.js';

export interface RunOptions {
  prompt: string;
  context: string;
  timeoutMs: number;
  onChunk?: (text: string) => void;
  onStderr?: (text: string) => void;
  signal?: AbortSignal;
  mcpServers?: McpServerConfig[];
  goalContext?: GoalContext;
}

export interface RunResult {
  exitCode: number | null;
  fullOutput: string;
  durationMs: number;
  timedOut: boolean;
  cancelled: boolean;
  aborted: boolean;
}

function renderArgs(template: string[], prompt: string): string[] {
  return template.map((arg) => arg.replace(/\{prompt\}/g, prompt));
}

export function buildContextPrompt(
  projectName: string,
  history: string[],
  userMessage: string,
  systemPrompt?: string | null,
): string {
  const parts: string[] = [];
  if (typeof systemPrompt === 'string' && systemPrompt.trim()) {
    parts.push(`[系统提示 / system prompt]\n${systemPrompt.trim()}\n[/系统提示]`);
  }
  if (history.length) {
    parts.push(
      `以下是项目「${projectName}」里此前的对话，按时间顺序给你作上下文参考：\n\n${history.join('\n\n')}\n\n---\n\n现在轮到你了，请基于以上上下文回应下面的请求：`,
    );
  }
  parts.push(userMessage);
  return parts.join('\n\n');
}

export async function runAgent(
  agent: Pick<Agent, 'id' | 'command' | 'argsTemplate' | 'cwd' | 'name' | 'kind'>,
  opts: RunOptions,
): Promise<RunResult> {
  const args = renderArgs(agent.argsTemplate, opts.prompt);
  const start = Date.now();
  const cwd = agent.cwd ?? process.cwd();

  logger.info('agent:spawn', {
    agent_id: agent.id,
    kind: agent.kind,
    command: agent.command,
    args: args.map((a) => (a.length > 80 ? a.slice(0, 77) + '...' : a)),
    cwd,
    timeout_ms: opts.timeoutMs,
  });

  return new Promise<RunResult>(async (resolve) => {
    let cancelled = false;
    let timedOut = false;
    let aborted = false;
    let done = false;

    const plan = await prepareSpawnPlan(agent, {
      prompt: opts.prompt,
      mcpServers: opts.mcpServers,
      goalContext: opts.goalContext,
    });
    args.length = 0;
    args.push(...plan.args);

    const child = spawn(plan.command, args, {
      cwd,
      env: plan.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: plan.useShell,
    });

    const finish = (overrides: Partial<RunResult> = {}) => {
      if (done) return;
      done = true;
      if (!child.killed) {
        child.kill('SIGTERM');
        setTimeout(() => {
          if (!child.killed) child.kill('SIGKILL');
        }, 2000);
      }
      const durationMs = Date.now() - start;
      logger.info('agent:close', {
        agent_id: agent.id,
        exit_code: child.exitCode,
        duration_ms: durationMs,
        timed_out: timedOut,
        cancelled,
        aborted,
        ...overrides,
      });
      resolve({
        exitCode: child.exitCode,
        fullOutput: (overrides.fullOutput as string) ?? '',
        durationMs,
        timedOut,
        cancelled,
        aborted,
        ...overrides,
      });
    };

    const timeoutHandle = setTimeout(() => {
      console.error('[TRACE] runAgent TIMEOUT FIRED', { agentId: agent.id, timeoutMs: opts.timeoutMs });
      if (!done) {
        timedOut = true;
        logger.warn('agent:timeout', { agent_id: agent.id, timeout_ms: opts.timeoutMs });
        finish({ fullOutput: '' });
      }
    }, opts.timeoutMs);
    console.error('[TRACE] runAgent timeout scheduled', { agentId: agent.id, timeoutMs: opts.timeoutMs, willFireAt: new Date(Date.now() + opts.timeoutMs).toISOString() });

    const acHandler = () => {
      if (!done) {
        aborted = true;
        cancelled = true;
        logger.info('agent:aborted', { agent_id: agent.id });
        finish({ fullOutput: '' });
      }
    };
    opts.signal?.addEventListener('abort', acHandler, { once: true });

    child.on('error', (err) => {
      clearTimeout(timeoutHandle);
      opts.signal?.removeEventListener('abort', acHandler);
      cleanupSpawnPlan(plan);
      finish({ fullOutput: '' });
    });

    child.on('close', (code) => {
      clearTimeout(timeoutHandle);
      opts.signal?.removeEventListener('abort', acHandler);
      if (!done) {
        let fileOutput = '';
        try {
          if (existsSync(plan.outputFile)) {
            fileOutput = readFileSync(plan.outputFile, 'utf8');
          }
        } catch (err) {
          logger.warn('agent:output_file_read_failed', { agent_id: agent.id, error: (err as Error).message });
        }
        cleanupSpawnPlan(plan);
        const combinedOutput = fullOutput && fileOutput
          ? fullOutput + '\n' + fileOutput
          : fileOutput || fullOutput;
        finish({ exitCode: code ?? null, fullOutput: combinedOutput });
      }
    });

    child.on('spawn', () => {
      logger.info('agent:child_spawned', { agent_id: agent.id, pid: child.pid });
    });

    let fullOutput = '';

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      fullOutput += text;
      opts.onChunk?.(text);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (opts.onStderr) opts.onStderr(chunk.toString('utf8'));
    });
  });
}

export interface RetryHooks {
  onChunk?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
  // Fired before each RETRY (not the first attempt).
  // Lets the caller reset per-message state (content, status, SSE 'message_start')
  // and bump the retry counter.
  onRetryStart?: (info: { failedAttempt: number; nextAttempt: number; result: RunResult }) => void | Promise<void>;
  // Fired once when the loop ends — for any outcome (success / cancel / fail / error).
  // The caller inspects result.cancelled / .timedOut / .exitCode to decide what to do.
  onComplete?: (result: RunResult, totalAttempts: number) => void | Promise<void>;
  // Optional per-attempt abort signal (mention-router uses per-message abort registry).
  // The returned `release` is called in a finally block after every attempt.
  acquireAbort?: () => { signal: AbortSignal | undefined; release: () => void };
  // Optional pre-spawn cancel check (mention-router checks messagesRepo for cancelled status).
  isCancelled?: () => boolean;
}

export interface RetryOptions extends Omit<RunOptions, 'prompt' | 'context' | 'onChunk' | 'onStderr'> {
  prompt: string;
  context: string;
  maxRetries: number;
  hooks?: RetryHooks;
}

export interface RetryResult extends RunResult {
  retries: number;
  output: string;
}

function emptyResult(overrides: Partial<RunResult> = {}): RunResult {
  return {
    exitCode: null,
    fullOutput: '',
    durationMs: 0,
    timedOut: false,
    cancelled: false,
    aborted: false,
    ...overrides,
  };
}

export async function runAgentWithRetry(
  agent: Pick<Agent, 'id' | 'command' | 'argsTemplate' | 'cwd' | 'name' | 'kind'>,
  opts: RetryOptions,
): Promise<RetryResult> {
  const hooks = opts.hooks;
  let retries = 0;
  let lastOutput = '';
  let lastResult: RunResult | null = null;

  while (retries <= opts.maxRetries) {
    if (opts.signal?.aborted) {
      const r = emptyResult({ cancelled: true, aborted: true });
      await hooks?.onComplete?.(r, retries);
      return { ...r, retries, output: '' };
    }

    if (hooks?.isCancelled?.()) {
      const r = emptyResult({ cancelled: true });
      await hooks?.onComplete?.(r, retries);
      return { ...r, retries, output: '' };
    }

    if (retries > 0) {
      await sleep(500 * Math.pow(2, retries - 1));
      logger.info('agent:retry', { agent_id: agent.id, retry: retries });
      const failedResult = lastResult ?? emptyResult({ fullOutput: lastOutput });
      await hooks?.onRetryStart?.({
        failedAttempt: retries,
        nextAttempt: retries + 1,
        result: failedResult,
      });
    }

    let abort: { signal: AbortSignal | undefined; release: () => void } | undefined;
    try {
      abort = hooks?.acquireAbort?.();
      const result = await runAgent(agent, {
        prompt: opts.prompt,
        context: opts.context,
        timeoutMs: opts.timeoutMs,
        onChunk: hooks?.onChunk ?? (() => {}),
        onStderr: hooks?.onStderr,
        signal: abort?.signal ?? opts.signal,
        goalContext: opts.goalContext,
        mcpServers: opts.mcpServers,
      });
      lastResult = result;
      lastOutput = result.fullOutput;

      if (result.cancelled || result.aborted) {
        await hooks?.onComplete?.(result, retries + 1);
        return { ...result, retries, output: result.fullOutput };
      }

      // Don't retry on timeout — the same operation would just hit the
      // same wall again, leaving the user staring at "思考中" for
      // `maxRetries × timeoutMs` (default 2 × 60s = 2 minutes extra).
      if (result.timedOut) {
        await hooks?.onComplete?.(result, retries + 1);
        return { ...result, retries, output: result.fullOutput };
      }

      const failed = result.exitCode !== 0 && result.exitCode !== null;
      if (!failed) {
        await hooks?.onComplete?.(result, retries + 1);
        return { ...result, retries, output: result.fullOutput };
      }

      if (retries >= opts.maxRetries) {
        await hooks?.onComplete?.(result, retries + 1);
        return { ...result, retries, output: result.fullOutput };
      }

      retries++;
    } catch (err) {
      logger.warn('agent:retry_loop:exception', { agent_id: agent.id, retry: retries, error: (err as Error).message });
      if (retries >= opts.maxRetries) {
        const r = emptyResult();
        await hooks?.onComplete?.(r, retries + 1);
        return { ...r, retries, output: '' };
      }
      retries++;
    } finally {
      try { abort?.release(); } catch { /* swallow release errors */ }
    }
  }

  const fallback = lastResult ?? emptyResult({ fullOutput: lastOutput });
  await hooks?.onComplete?.(fallback, retries);
  return { ...fallback, retries, output: lastOutput };
}
