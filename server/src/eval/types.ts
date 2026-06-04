import { z } from 'zod';

export const CheckTypeSchema = z.enum([
  'success',
  'finished',
  'contains',
  'not_contains',
  'regex',
  'timeout_within',
  'min_output_chars',
  'max_retries',
  'judge',
]);

export type CheckType = z.infer<typeof CheckTypeSchema>;

const CheckBaseSchema = z.object({
  type: CheckTypeSchema,
  description: z.string().optional(),
});

const SuccessCheckSchema = CheckBaseSchema.extend({ type: z.literal('success') });
const FinishedCheckSchema = CheckBaseSchema.extend({ type: z.literal('finished') });
const ContainsCheckSchema = CheckBaseSchema.extend({
  type: z.literal('contains'),
  value: z.string().min(1),
  caseSensitive: z.boolean().optional(),
});
const NotContainsCheckSchema = CheckBaseSchema.extend({
  type: z.literal('not_contains'),
  value: z.string().min(1),
  caseSensitive: z.boolean().optional(),
});
const RegexCheckSchema = CheckBaseSchema.extend({
  type: z.literal('regex'),
  pattern: z.string().min(1),
  flags: z.string().optional(),
});
const TimeoutWithinCheckSchema = CheckBaseSchema.extend({
  type: z.literal('timeout_within'),
  seconds: z.number().positive(),
});
const MinOutputCharsCheckSchema = CheckBaseSchema.extend({
  type: z.literal('min_output_chars'),
  chars: z.number().int().nonnegative(),
});
const MaxRetriesCheckSchema = CheckBaseSchema.extend({
  type: z.literal('max_retries'),
  count: z.number().int().nonnegative(),
});

const JudgeCheckSchema = CheckBaseSchema.extend({
  type: z.literal('judge'),
  // Criteria the judge LLM is asked to evaluate.
  // Free-form: keep it short and unambiguous so the judge can return PASS/FAIL.
  criteria: z.string().min(1),
  // Optional: minimum confidence (0..1) the judge must report for the case to pass.
  minConfidence: z.number().min(0).max(1).optional(),
  // Optional: which agent the judge is (must be a configured agent in the eval project).
  // Defaults to the same agent under test. For LLM-as-judge, set this to a different
  // (typically stronger) agent like "claude".
  judgeAgent: z.string().min(1).optional(),
});

export const CheckSchema = z.discriminatedUnion('type', [
  SuccessCheckSchema,
  FinishedCheckSchema,
  ContainsCheckSchema,
  NotContainsCheckSchema,
  RegexCheckSchema,
  TimeoutWithinCheckSchema,
  MinOutputCharsCheckSchema,
  MaxRetriesCheckSchema,
  JudgeCheckSchema,
]);

export type Check = z.infer<typeof CheckSchema>;
export type SuccessCheck = z.infer<typeof SuccessCheckSchema>;
export type FinishedCheck = z.infer<typeof FinishedCheckSchema>;
export type ContainsCheck = z.infer<typeof ContainsCheckSchema>;
export type NotContainsCheck = z.infer<typeof NotContainsCheckSchema>;
export type RegexCheck = z.infer<typeof RegexCheckSchema>;
export type TimeoutWithinCheck = z.infer<typeof TimeoutWithinCheckSchema>;
export type MinOutputCharsCheck = z.infer<typeof MinOutputCharsCheckSchema>;
export type MaxRetriesCheck = z.infer<typeof MaxRetriesCheckSchema>;
export type JudgeCheck = z.infer<typeof JudgeCheckSchema>;
export type CheckBase = z.infer<typeof CheckBaseSchema>;

export const TestCaseSchema = z.object({
  id: z.string().min(1),
  description: z.string().optional(),
  agent: z.string().min(1),
  prompt: z.string().min(1),
  timeoutSeconds: z.number().int().positive().optional(),
  expect: z.array(CheckSchema).min(1),
});

export type TestCase = z.infer<typeof TestCaseSchema>;

export type CaseOutcome = 'passed' | 'failed' | 'errored';

export interface CheckResult {
  type: CheckType;
  description?: string;
  passed: boolean;
  actual: string;
  expected?: string;
  error?: string;
}

export interface CaseResult {
  id: string;
  description?: string;
  agent: string;
  outcome: CaseOutcome;
  durationMs: number;
  exitCode: number | null;
  timedOut: boolean;
  cancelled: boolean;
  retries: number;
  output: string;
  checkResults: CheckResult[];
  error?: string;
}

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  errored: number;
  totalDurationMs: number;
  startedAt: string;
  finishedAt: string;
  baseUrl: string;
}

export interface RunReport {
  summary: RunSummary;
  cases: CaseResult[];
}
