import { writeFileSync } from 'node:fs';
import { resolveExecutable } from '../src/bridge/agent-spawn.ts';

const cases = ['claude', 'D:\\OpenClaw-green\\env\\nodejs\\claude.cmd', 'C:\\Windows\\System32\\notepad.exe', 'echo'];
const lines = cases.map((c) => `${c} => ${JSON.stringify(resolveExecutable(c))}`);
writeFileSync('data/probe-resolve2.out', lines.join('\n') + '\n');
