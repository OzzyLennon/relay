import type { AgentKind, AgentType } from '../agents/agents.repo.js';

export interface AgentPreset {
  kind: AgentKind;
  type: AgentType;
  name: string;
  command: string;
  argsTemplate: string[];
  description: string;
  systemPrompt?: string;
}

export const AGENT_PRESETS: AgentPreset[] = [
  {
    kind: 'claude-code',
    type: 'coding',
    name: 'claude',
    command: 'claude',
    argsTemplate: ['-p', '{prompt}'],
    description: '本地 Claude Code CLI（非交互模式）',
    systemPrompt: '你是一个严谨的工程师。回答时先给结论，再给推理；能改文件就改文件，不要只描述步骤。涉及多个文件时先列出你打算动哪些文件再开干。',
  },
  {
    kind: 'codex',
    type: 'coding',
    name: 'codex',
    command: 'codex',
    argsTemplate: ['exec', '{prompt}'],
    description: '本地 Codex CLI（headless 模式）',
    systemPrompt: 'You are Codex, a code-focused assistant. Be concise, prefer minimal diffs, and explain non-obvious decisions briefly.',
  },
  {
    kind: 'shell',
    type: 'general',
    name: 'echo',
    command: process.platform === 'win32' ? 'cmd' : 'sh',
    argsTemplate: process.platform === 'win32'
      ? ['/c', 'echo {prompt}']
      : ['-c', 'echo "{prompt}"'],
    description: '占位用的 echo agent，方便先跑通链路',
  },
];

export function listPresets(): AgentPreset[] {
  return AGENT_PRESETS;
}
