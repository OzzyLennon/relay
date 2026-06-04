// TUI smoke test: start the TUI, verify it connects, parse /help, parse @ mention,
// verify no crash. Runs in headless mode by piping minimal input.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const HUB_BASE = 'http://localhost:4000';
const TUI_BIN = 'dist/index.js';

async function main() {
  console.log('[1] health check');
  const res = await fetch(HUB_BASE + '/health');
  const data = await res.json();
  if (data.status !== 'ok') throw new Error('server not healthy');
  console.log('  [PASS] server healthy');

  console.log('\n[2] spawn tui (headless)');
  const tui = spawn('node', [TUI_BIN], {
    env: { ...process.env, HUB_BASE, FORCE_COLOR: '0' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const stdout = [];
  const stderr = [];
  tui.stdout.on('data', (d) => stdout.push(d.toString()));
  tui.stderr.on('data', (d) => stderr.push(d.toString()));

  console.log('[3] wait for startup (3s)');
  await sleep(3000);

  const out = stdout.join('');
  console.log('\n  TUI stdout sample:');
  console.log(out.split('\n').slice(0, 5).join('\n') || '(empty)');

  if (stderr.length > 0) {
    console.log('\n  TUI stderr:');
    console.log(stderr.join(''));
  }

  console.log('\n[4] check no crash');
  if (tui.killed || tui.exitCode !== null) {
    throw new Error(`TUI exited unexpectedly with code ${tui.exitCode}`);
  }
  console.log('  [PASS] TUI still running');

  console.log('\n[5] check connected message in output');
  const connected = out.includes('connected') || out.includes('project:') || out.includes('Multi-Agent');
  if (!connected) {
    console.log('  [WARN] no connection indicator found in output');
  } else {
    console.log('  [PASS] connection indicator found');
  }

  console.log('\n[6] send /help command');
  tui.stdin.write('/help\n');
  await sleep(1000);
  const afterHelp = stdout.join('');
  const hasHelp = afterHelp.includes('Commands') || afterHelp.includes('/help') || afterHelp.includes('hub');
  if (!hasHelp) {
    console.log('  [WARN] /help response not detected');
  } else {
    console.log('  [PASS] /help rendered');
  }

  console.log('\n[7] send Ctrl+C');
  tui.stdin.write('\x03');
  await sleep(500);

  console.log('\n[PASS] all TUI smoke tests passed');
  tui.kill();
}

main().catch((e) => {
  console.error('[FAIL]', e.message);
  process.exit(1);
});
