import { EvalClient } from './client.js';
import { runAllChecks, type JudgeRunner } from './checks.js';
import type { CaseResult, RunReport, RunSummary, TestCase } from './types.js';

export interface RunOptions {
  baseUrl: string;
  projectName?: string;
  cases: TestCase[];
  defaultTimeoutSeconds?: number;
  // Optional: when set, 'judge' type checks delegate to this function.
  // See server/eval/README.md §"LLM-as-judge" for the contract.
  judgeRunner?: JudgeRunner;
  onCaseStart?: (tc: TestCase, index: number, total: number) => void;
  onCaseEnd?: (result: CaseResult, index: number, total: number) => void;
}

async function runOneCase(
  baseUrl: string,
  username: string,
  password: string,
  projectName: string,
  tc: TestCase,
  defaultTimeoutSeconds: number,
  judgeRunner: JudgeRunner | undefined,
): Promise<CaseResult> {
  const caseStart = Date.now();
  const client = new EvalClient({ baseUrl, username, password });
  await client.ensureAuth();
  await client.createProject(projectName, 'eval-framework isolated project');
  const agent = await client.ensureAgentByName(tc.agent);
  const timeoutMs = (tc.timeoutSeconds ?? defaultTimeoutSeconds ?? 30) * 1000;

  try {
    const userMsg = await client.sendMessage(`@${tc.agent} ${tc.prompt}`);
    const { agentMsg } = await client.pollForAgentReply(userMsg.id, {
      timeoutMs,
      intervalMs: 200,
      agentId: agent.id,
    });

    const durationMs = Date.now() - caseStart;
    const timedOut = agentMsg.status === 'timeout';
    const cancelled = agentMsg.status === 'cancelled';
    const failed = agentMsg.status === 'error';

    const checkResults = await runAllChecks(tc.expect, {
      caseResult: {
        id: tc.id,
        agent: tc.agent,
        outcome: 'passed',
        durationMs: 0,
        exitCode: 0,
        timedOut,
        cancelled,
        retries: agentMsg.retryCount,
        output: agentMsg.content,
        checkResults: [],
      },
      judgeRunner,
      client,
      agentId: agent.id,
    });
    const allPassed = checkResults.every((r) => r.passed);
    const outcome: CaseResult['outcome'] = (timedOut || failed || cancelled)
      ? 'failed'
      : (allPassed ? 'passed' : 'failed');

    return {
      id: tc.id,
      description: tc.description,
      agent: tc.agent,
      outcome,
      durationMs,
      exitCode: failed ? 1 : 0,
      timedOut,
      cancelled,
      retries: agentMsg.retryCount,
      output: agentMsg.content,
      checkResults,
      error: (failed && !agentMsg.content) ? `agent errored with status=${agentMsg.status}` : undefined,
    };
  } catch (err) {
    return {
      id: tc.id,
      description: tc.description,
      agent: tc.agent,
      outcome: 'errored',
      durationMs: Date.now() - caseStart,
      exitCode: null,
      timedOut: false,
      cancelled: false,
      retries: 0,
      output: '',
      checkResults: [],
      error: (err as Error).message,
    };
  }
}

export async function runCases(opts: RunOptions): Promise<RunReport> {
  const startedAt = new Date();
  const username = 'eval_' + Date.now();
  const password = 'evalpass1234';
  const baseProjectName = opts.projectName
    ?? `eval-${startedAt.toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;

  // sanity-check the server is reachable before running anything
  const probe = new EvalClient({ baseUrl: opts.baseUrl, username: 'probe', password: 'probe' });
  await probe.health();

  const results: CaseResult[] = [];
  for (let i = 0; i < opts.cases.length; i++) {
    const tc = opts.cases[i];
    opts.onCaseStart?.(tc, i, opts.cases.length);
    const projectName = `${baseProjectName}--${tc.id}`;
    const r = await runOneCase(
      opts.baseUrl,
      username,
      password,
      projectName,
      tc,
      opts.defaultTimeoutSeconds ?? 30,
      opts.judgeRunner,
    );
    results.push(r);
    opts.onCaseEnd?.(r, i, opts.cases.length);
  }

  const finishedAt = new Date();
  const summary: RunSummary = {
    total: results.length,
    passed: results.filter((r) => r.outcome === 'passed').length,
    failed: results.filter((r) => r.outcome === 'failed').length,
    errored: results.filter((r) => r.outcome === 'errored').length,
    totalDurationMs: finishedAt.getTime() - startedAt.getTime(),
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    baseUrl: opts.baseUrl,
  };

  return { summary, cases: results };
}
