#!/usr/bin/env node
// Eval framework CLI — loads test cases from server/eval/cases/*.json,
// runs them against the server at --base-url, prints a report.
import { resolve, join, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname } from 'node:path';
import { loadCasesFromDir } from '../src/eval/loader.js';
import { runCases } from '../src/eval/runner.js';
import { printConsoleReport, writeJsonReport } from '../src/eval/report.js';
import type { JudgeRunner } from '../src/eval/checks.js';

interface CliOpts {
  baseUrl: string;
  casesDir: string;
  only: Set<string> | null;
  agent: string | null;
  defaultTimeoutSeconds: number;
  jsonOut: string | null;
  projectName: string | null;
  judgeScript: string | null;
}

function parseArgs(argv: string[]): CliOpts {
  const opts: CliOpts = {
    baseUrl: process.env.EVAL_BASE_URL ?? 'http://localhost:4000',
    casesDir: resolve(dirname(fileURLToPath(import.meta.url)), '..', 'eval', 'cases'),
    only: null,
    agent: null,
    defaultTimeoutSeconds: 30,
    jsonOut: null,
    projectName: null,
    judgeScript: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    const eat = () => { i++; return next; };
    switch (arg) {
      case '--base-url': opts.baseUrl = eat() ?? opts.baseUrl; break;
      case '--cases-dir': opts.casesDir = resolve(eat() ?? opts.casesDir); break;
      case '--only': {
        const v = eat();
        if (v) opts.only = new Set(v.split(',').map((s) => s.trim()).filter(Boolean));
        break;
      }
      case '--agent': opts.agent = eat() ?? null; break;
      case '--default-timeout': opts.defaultTimeoutSeconds = Number(eat() ?? '30'); break;
      case '--json-out': opts.jsonOut = resolve(eat() ?? ''); break;
      case '--project-name': opts.projectName = eat() ?? null; break;
      case '--judge-script': {
        const v = eat();
        if (v) opts.judgeScript = isAbsolute(v) ? v : resolve(process.cwd(), v);
        break;
      }
      case '-h':
      case '--help': {
        printHelp();
        process.exit(0);
      }
      default:
        console.error(`unknown arg: ${arg}`);
        printHelp();
        process.exit(2);
    }
  }
  return opts;
}

function printHelp(): void {
  console.log(`eval.ts — run test cases against a running server

Usage:
  npx tsx scripts/eval.ts [options]

Options:
  --base-url <url>          server URL (default: $EVAL_BASE_URL or http://localhost:4000)
  --cases-dir <dir>         directory of .json test cases (default: server/eval/cases)
  --only <ids>              comma-separated case ids to run (e.g. "echo-hello,claude-fizzbuzz")
  --agent <name>            filter to cases using a specific agent
  --default-timeout <sec>   per-case timeout in seconds (default: 30)
  --json-out <path>         also dump a machine-readable report to this file
  --project-name <name>     override the auto-generated eval project name
  --judge-script <path>     path to a TS/JS file that exports a default JudgeRunner
                            (enables 'judge' type checks — see server/eval/README.md)
  -h | --help               show this help

Each test case is a .json file:
  {
    "id": "echo-hello",
    "description": "Echo agent should echo back",
    "agent": "echo",
    "prompt": "hello world",
    "timeoutSeconds": 15,         // optional
    "expect": [
      { "type": "success" },
      { "type": "contains", "value": "hello world" },
      { "type": "timeout_within", "seconds": 10 }
    ]
  }

Check types: success | finished | contains | not_contains | regex | timeout_within |
             min_output_chars | max_retries | judge (requires --judge-script)
`);
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const cases = await loadCasesFromDir(opts.casesDir, {
    filterIds: opts.only ?? undefined,
    filterAgent: opts.agent ?? undefined,
  });
  if (cases.length === 0) {
    console.error(`no test cases found in ${opts.casesDir}`);
    if (opts.only || opts.agent) {
      console.error(`  (filters: only=${[...(opts.only ?? [])].join(',') || '*'} agent=${opts.agent ?? '*'})`);
    }
    process.exit(2);
  }

  let judgeRunner: JudgeRunner | undefined;
  if (opts.judgeScript) {
    const url = pathToFileURL(opts.judgeScript).href;
    const mod = await import(url);
    judgeRunner = (mod.default ?? mod.judgeRunner) as JudgeRunner;
    if (typeof judgeRunner !== 'function') {
      throw new Error(`judge script ${opts.judgeScript} must default-export a JudgeRunner function`);
    }
    console.log(`[eval] judgeScript=${opts.judgeScript}`);
  }

  console.log(`[eval] baseUrl=${opts.baseUrl}`);
  console.log(`[eval] casesDir=${opts.casesDir}`);
  console.log(`[eval] running ${cases.length} case(s): ${cases.map((c) => c.id).join(', ')}`);

  const report = await runCases({
    baseUrl: opts.baseUrl,
    projectName: opts.projectName ?? undefined,
    cases,
    defaultTimeoutSeconds: opts.defaultTimeoutSeconds,
    judgeRunner,
    onCaseStart: (tc, i, total) => {
      console.log(`\n[${i + 1}/${total}] ▶ ${tc.id}  (agent=${tc.agent})`);
    },
    onCaseEnd: (r, i, total) => {
      const sym = r.outcome === 'passed' ? '✅' : r.outcome === 'failed' ? '❌' : '⚠️ ';
      console.log(`[${i + 1}/${total}] ${sym} ${r.outcome.padEnd(7)}  ${r.id}  (${r.durationMs}ms)`);
    },
  });

  printConsoleReport(report);

  if (opts.jsonOut) {
    await writeJsonReport(report, opts.jsonOut);
    console.log(`\n[eval] JSON report: ${opts.jsonOut}`);
  }

  const exitCode = report.summary.failed === 0 && report.summary.errored === 0 ? 0 : 1;
  process.exit(exitCode);
}

main().catch((err) => {
  console.error('\n[eval] FATAL:', err.message);
  if (err.stack) console.error(err.stack);
  process.exit(2);
});
