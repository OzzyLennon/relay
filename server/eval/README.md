# Eval Framework

A lightweight regression + benchmark harness for agents in this multi-agent hub. It runs
a set of JSON-defined test cases against a running server, asserts on the agent's response,
and prints a console report (plus an optional JSON report for CI).

## Quick start

```bash
# 1. Start the server
cd ../..  # repo root
npm run dev   # in ./server

# 2. In another terminal, run the eval
cd server
npm run eval
```

By default it loads every `*.json` file in [`cases/`](./cases/) and runs each in its own
isolated project (so session history / agent state don't leak between cases).

## Test case format

Each test case is a single JSON file. Example:

```json
{
  "id": "claude-fizzbuzz",
  "description": "Agent must produce a correct FizzBuzz for 1..15",
  "agent": "claude",
  "prompt": "Print FizzBuzz for 1 to 15, one per line.",
  "timeoutSeconds": 30,
  "expect": [
    { "type": "success" },
    { "type": "contains", "value": "FizzBuzz" },
    { "type": "regex", "pattern": "^1\\n2\\nFizz\\n4\\nBuzz\\nFizz\\n7", "flags": "m",
      "description": "first 7 lines must be correct" },
    { "type": "timeout_within", "seconds": 20 }
  ]
}
```

| Field           | Type     | Required | Notes                                          |
|-----------------|----------|----------|------------------------------------------------|
| `id`            | string   | yes      | unique; used for filtering (`--only`)          |
| `description`   | string   | no       | shown in the report                            |
| `agent`         | string   | yes      | must be a preset name (`echo`, `claude`, ...) or an existing agent in the eval project |
| `prompt`        | string   | yes      | the user message (auto-prefixed with `@<agent>`) |
| `timeoutSeconds`| number   | no       | per-case timeout (default: `--default-timeout` or 30) |
| `expect`        | Check[]  | yes      | list of assertions; ALL must pass for the case to pass |

## Check types

| `type`               | Args                            | Pass condition |
|----------------------|---------------------------------|----------------|
| `success`            | —                               | `exitCode === 0 && !timedOut && !cancelled` |
| `finished`           | —                               | `!cancelled` (allows error/timeout) |
| `contains`           | `value`, `caseSensitive?`       | `output.includes(value)` |
| `not_contains`       | `value`, `caseSensitive?`       | `!output.includes(value)` |
| `regex`              | `pattern`, `flags?`             | `new RegExp(pattern, flags).test(output)` |
| `timeout_within`     | `seconds`                       | `durationMs / 1000 <= seconds` |
| `min_output_chars`   | `chars`                         | `output.length >= chars` |
| `max_retries`        | `count`                         | `retries <= count` |
| `judge`              | `criteria`, `minConfidence?`, `judgeAgent?` | delegated to a custom `JudgeRunner` (see below) |

Every check accepts an optional `description` string for nicer reports.

## CLI

```
npx tsx scripts/eval.ts [options]

  --base-url <url>          server URL (default: $EVAL_BASE_URL or http://localhost:4000)
  --cases-dir <dir>         directory of .json test cases (default: server/eval/cases)
  --only <ids>              comma-separated case ids to run
  --agent <name>            filter to cases using a specific agent
  --default-timeout <sec>   per-case timeout in seconds (default: 30)
  --json-out <path>         also dump a machine-readable report to this file
  --project-name <name>     override the auto-generated eval project name
  --judge-script <path>     path to a TS/JS file that exports a default JudgeRunner
                            (enables 'judge' type checks — see "LLM-as-judge" below)
  -h | --help               show this help
```

Exit code is `0` if all cases passed, `1` if any failed, `2` on a fatal error (e.g. server
unreachable, invalid test case).

### Filtering examples

```bash
# run a single case
npx tsx scripts/eval.ts --only echo-greets-back

# run only cases for a particular agent
npx tsx scripts/eval.ts --agent echo

# save a CI-friendly report
npx tsx scripts/eval.ts --json-out ./eval-report.json
```

## Programmatic API

The framework is also a library. From another TypeScript module:

```ts
import { runCases } from './src/eval/runner.js';
import { loadCasesFromDir } from './src/eval/loader.js';
import { printConsoleReport, writeJsonReport } from './src/eval/report.js';

const cases = await loadCasesFromDir('./server/eval/cases');
const report = await runCases({
  baseUrl: 'http://localhost:4000',
  cases,
  // judgeRunner: myCustomJudge,  // optional
  onCaseEnd: (r) => console.log(`${r.id} -> ${r.outcome}`),
});
printConsoleReport(report);
process.exit(report.summary.failed === 0 && report.summary.errored === 0 ? 0 : 1);
```

The `RunReport` shape (also written to `--json-out`):

```ts
{
  summary: { total, passed, failed, errored, totalDurationMs, startedAt, finishedAt, baseUrl },
  cases: [
    {
      id, description, agent, outcome, durationMs,
      exitCode, timedOut, cancelled, retries, output,
      checkResults: [{ type, description, passed, actual, expected, error }],
      error?,
    }
  ]
}
```

## LLM-as-judge

The `judge` check is a hook for subjective quality assessment. It's intentionally not
wired up in the base framework — you opt in by passing a `JudgeRunner`:

```ts
// my-judge.ts
import type { JudgeRunner } from './src/eval/checks.js';

const myJudge: JudgeRunner = async (input) => {
  // 1. Build a prompt for the judge agent
  const judgePrompt = `You are evaluating an agent's response.

Criteria: ${input.check.criteria}

Agent's response:
"""
${input.agentOutput}
"""

Respond in EXACTLY this format:
VERDICT: PASS or FAIL
CONFIDENCE: 0.0..1.0
REASON: <one sentence>`;

  // 2. Send the prompt to the judge agent via the same client
  const userMsg = await input.client.sendMessage(`@${input.judgeAgent ?? 'claude'} ${judgePrompt}`);
  const { agentMsg } = await input.client.pollForAgentReply(userMsg.id, { timeoutMs: 60_000 });

  // 3. Parse PASS/FAIL + confidence
  const verdict = /^VERDICT:\s*(PASS|FAIL)/m.exec(agentMsg.content)?.[1];
  const confidence = Number(/^CONFIDENCE:\s*([\d.]+)/m.exec(agentMsg.content)?.[1] ?? '0');
  return {
    passed: verdict === 'PASS',
    confidence,
    reason: agentMsg.content.slice(0, 300),
  };
};

export default myJudge;
```

Then run with:

```bash
npx tsx scripts/eval.ts --judge-script ./my-judge.ts
```

A test case that uses a judge check:

```json
{
  "id": "claude-tone-is-friendly",
  "agent": "claude",
  "prompt": "Explain recursion to a beginner.",
  "expect": [
    { "type": "success" },
    { "type": "judge", "criteria": "tone is friendly and accessible to beginners", "minConfidence": 0.7, "judgeAgent": "claude" }
  ]
}
```

The runner ensures the judge agent is added to the per-case project automatically (so you
don't have to preconfigure anything beyond having the preset exist on the server).

## Extending the framework

* **New check type**: add a new variant in [`src/eval/types.ts`](../src/eval/types.ts)
  (Zod schema + discriminated union) and a `case` in
  [`src/eval/checks.ts`](../src/eval/checks.ts). The compiler will tell you if you forgot.
* **Custom runner behavior**: call `runCases` directly (see "Programmatic API") and
  post-process `report` however you like.
* **Side-by-side agent benchmarks**: write a wrapper that calls `runCases` once per
  agent (filtering with `--agent`), then diff the resulting `RunReport`s.
* **CI integration**: `npm run eval -- --json-out report.json` exits non-zero on any
  failure — drop it into your CI as a required check.

## Directory layout

```
server/eval/
├── README.md           ← you are here
├── cases/              ← test cases (.json, one per file)
│   ├── echo-greets-back.json
│   ├── echo-long-payload.json
│   └── echo-case-insensitive.json
server/src/eval/        ← framework source
├── types.ts            ← Zod schemas (TestCase, Check variants, results)
├── checks.ts           ← built-in check implementations + JudgeRunner hook
├── client.ts           ← HTTP client (auth, projects, agents, messages, polling)
├── loader.ts           ← load + validate cases from disk
├── runner.ts           ← orchestrator (per-case isolated project)
└── report.ts           ← console + JSON report rendering
server/scripts/
└── eval.ts             ← CLI entry
```
