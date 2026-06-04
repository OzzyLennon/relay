import { writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { CaseResult, RunReport } from './types.js';

const SYM = { passed: '✅', failed: '❌', errored: '⚠️ ' };

function fmtMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function colorize(sym: string, outcome: CaseResult['outcome']): string {
  if (outcome === 'passed') return `\x1b[32m${sym}\x1b[0m`;
  if (outcome === 'failed') return `\x1b[31m${sym}\x1b[0m`;
  return `\x1b[33m${sym}\x1b[0m`;
}

export function printConsoleReport(report: RunReport): void {
  const { summary, cases } = report;
  const w = process.stdout.write.bind(process.stdout);
  const useColor = process.stdout.isTTY ?? false;
  const sym = (o: CaseResult['outcome']) => useColor ? colorize(SYM[o], o) : SYM[o];

  w('\n═══════════════════════════════════════════════════════\n');
  w('  Eval Report\n');
  w('═══════════════════════════════════════════════════════\n\n');

  w(`  baseUrl:    ${summary.baseUrl}\n`);
  w(`  started:    ${summary.startedAt}\n`);
  w(`  finished:   ${summary.finishedAt}\n`);
  w(`  duration:   ${fmtMs(summary.totalDurationMs)}\n\n`);

  w(`  ${sym('passed')} passed:   ${summary.passed}\n`);
  w(`  ${sym('failed')} failed:   ${summary.failed}\n`);
  w(`  ${sym('errored')} errored:  ${summary.errored}\n`);
  w(`  ─────────────────────\n`);
  w(`  total:      ${summary.total}\n\n`);

  if (cases.length === 0) {
    w('  (no test cases ran)\n');
  } else {
    w('  ── per-case ──\n');
    for (const c of cases) {
      w(`\n  ${sym(c.outcome)} ${c.id}  (${c.agent}, ${fmtMs(c.durationMs)})\n`);
      if (c.description) w(`     ${c.description}\n`);
      if (c.error) w(`     error: ${c.error}\n`);
      for (const cr of c.checkResults) {
        const mark = cr.passed ? '✓' : '✗';
        const desc = cr.description ? ` — ${cr.description}` : '';
        w(`     [${mark}] ${cr.type}${desc}  (${cr.actual})${cr.expected ? `  expected: ${cr.expected}` : ''}\n`);
      }
      if (c.outcome !== 'passed' && c.output) {
        const preview = c.output.length > 300 ? c.output.slice(0, 300) + '…' : c.output;
        w(`     output: ${preview.replace(/\n/g, '\n             ')}\n`);
      }
    }
  }

  w('\n═══════════════════════════════════════════════════════\n');
  const allOk = summary.failed === 0 && summary.errored === 0 && summary.passed > 0;
  w(`  ${allOk ? '✅ ALL PASSED' : '❌ HAS FAILURES'}  (${summary.passed}/${summary.total})\n`);
  w('═══════════════════════════════════════════════════════\n');
}

export async function writeJsonReport(report: RunReport, outPath: string): Promise<void> {
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
}
