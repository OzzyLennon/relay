import { resolveExecutable } from '../src/bridge/agent-spawn.ts';

const cases = [
  'claude',
  'D:\\OpenClaw-green\\env\\nodejs\\claude.ps1',
  'C:\\Windows\\System32\\notepad.exe',
  'echo',
  'foo.bat',
  'script.sh',
];
for (const c of cases) {
  const r = resolveExecutable(c);
  console.log(c, '=>', r);
}
