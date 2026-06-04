import type {
  Check,
  CheckResult,
  CaseResult,
  JudgeCheck,
} from './types.js';
import type { EvalClient } from './client.js';

export interface JudgeInput {
  check: JudgeCheck;
  agentOutput: string;
  agentId: string;
  judgeAgentId: string;
  client: EvalClient;
}

export type JudgeRunner = (input: JudgeInput) => Promise<{
  passed: boolean;
  confidence?: number;
  reason: string;
}>;

export interface CheckContext {
  caseResult: CaseResult;
  // Optional: when set, 'judge' type checks delegate to this function.
  // Without it, 'judge' checks return a clear "not wired up" failure.
  judgeRunner?: JudgeRunner;
  // Optional: required when a judge check is present and judgeRunner is set,
  // because the runner needs to resolve the judge agent and (typically) send it
  // the criteria + agent output via the same client the case used.
  client?: EvalClient;
  agentId?: string;
}

export async function runCheck(check: Check, ctx: CheckContext): Promise<CheckResult> {
  const base = (passed: boolean, actual: string, expected?: string, error?: string): CheckResult => ({
    type: check.type,
    description: check.description,
    passed,
    actual,
    expected,
    error,
  });

  try {
    const { caseResult } = ctx;

    switch (check.type) {
      case 'success': {
        const ok = caseResult.exitCode === 0 && !caseResult.timedOut && !caseResult.cancelled;
        return base(
          ok,
          `exitCode=${caseResult.exitCode} timedOut=${caseResult.timedOut} cancelled=${caseResult.cancelled}`,
          'exitCode=0 && !timedOut && !cancelled',
        );
      }

      case 'finished': {
        const ok = !caseResult.cancelled;
        return base(
          ok,
          `cancelled=${caseResult.cancelled}`,
          'cancelled=false',
        );
      }

      case 'contains': {
        const haystack = check.caseSensitive === false ? caseResult.output.toLowerCase() : caseResult.output;
        const needle = check.caseSensitive === false ? check.value.toLowerCase() : check.value;
        const ok = haystack.includes(needle);
        return base(
          ok,
          ok ? `output contains "${check.value}"` : `output does NOT contain "${check.value}" (caseSensitive=${check.caseSensitive ?? true})`,
          `contains "${check.value}"`,
        );
      }

      case 'not_contains': {
        const haystack = check.caseSensitive === false ? caseResult.output.toLowerCase() : caseResult.output;
        const needle = check.caseSensitive === false ? check.value.toLowerCase() : check.value;
        const ok = !haystack.includes(needle);
        return base(
          ok,
          ok ? `output does NOT contain "${check.value}"` : `output contains "${check.value}"`,
          `NOT contains "${check.value}"`,
        );
      }

      case 'regex': {
        let re: RegExp;
        try {
          re = new RegExp(check.pattern, check.flags ?? '');
        } catch (err) {
          return base(false, `invalid regex: ${(err as Error).message}`, check.pattern);
        }
        const m = re.exec(caseResult.output);
        const ok = m !== null;
        return base(
          ok,
          ok ? `regex matched: ${m![0].slice(0, 80)}` : 'regex did not match',
          `/${check.pattern}/${check.flags ?? ''}`,
        );
      }

      case 'timeout_within': {
        const sec = caseResult.durationMs / 1000;
        const ok = sec <= check.seconds;
        return base(
          ok,
          `${sec.toFixed(2)}s`,
          `<= ${check.seconds}s`,
        );
      }

      case 'min_output_chars': {
        const len = caseResult.output.length;
        const ok = len >= check.chars;
        return base(
          ok,
          `${len} chars`,
          `>= ${check.chars} chars`,
        );
      }

      case 'max_retries': {
        const ok = caseResult.retries <= check.count;
        return base(
          ok,
          `${caseResult.retries} retries`,
          `<= ${check.count}`,
        );
      }

      case 'judge': {
        return runJudgeCheck(check, ctx, base);
      }

      default: {
        const _exhaustive: never = check;
        return base(false, `unknown check type`, undefined, `unhandled: ${JSON.stringify(_exhaustive)}`);
      }
    }
  } catch (err) {
    return base(false, 'check threw', undefined, (err as Error).message);
  }
}

async function runJudgeCheck(
  check: JudgeCheck,
  ctx: CheckContext,
  base: (passed: boolean, actual: string, expected?: string, error?: string) => CheckResult,
): Promise<CheckResult> {
  if (!ctx.judgeRunner) {
    return base(
      false,
      'judge check is not wired up — pass a judgeRunner in RunOptions (see server/eval/README.md §LLM-as-judge)',
      `judge: "${check.criteria}"${check.minConfidence !== undefined ? ` (min confidence ${check.minConfidence})` : ''}`,
      'judge check requires a custom judgeRunner (LLM-as-judge not enabled by default)',
    );
  }
  if (!ctx.client || !ctx.agentId) {
    return base(
      false,
      'judge check needs ctx.client and ctx.agentId',
      `judge: "${check.criteria}"`,
      'runner did not pass client/agentId — file a bug',
    );
  }

  let judgeAgentId = ctx.agentId;
  if (check.judgeAgent) {
    try {
      const ja = await ctx.client.ensureAgentByName(check.judgeAgent);
      judgeAgentId = ja.id;
    } catch (err) {
      return base(
        false,
        `failed to resolve judge agent "${check.judgeAgent}": ${(err as Error).message}`,
        `judge: "${check.criteria}"`,
        'judge agent not found',
      );
    }
  }

  try {
    const r = await ctx.judgeRunner({
      check,
      agentOutput: ctx.caseResult.output,
      agentId: ctx.agentId,
      judgeAgentId,
      client: ctx.client,
    });
    const minConf = check.minConfidence ?? 0;
    const confOk = r.confidence === undefined || r.confidence >= minConf;
    const passed = r.passed && confOk;
    return {
      type: 'judge',
      description: check.description,
      passed,
      actual: r.reason,
      expected: `judge: "${check.criteria}"${minConf > 0 ? ` (min confidence ${minConf})` : ''}`,
      error: passed ? undefined : `confidence=${r.confidence ?? 'n/a'} < ${minConf}`,
    };
  } catch (err) {
    return base(false, `judge runner threw: ${(err as Error).message}`, `judge: "${check.criteria}"`);
  }
}

export async function runAllChecks(checks: Check[], ctx: CheckContext): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  for (const c of checks) {
    out.push(await runCheck(c, ctx));
  }
  return out;
}
