export type AgentKind = 'claude-code' | 'codex' | 'shell' | 'cloud';
export type AgentType = 'coding' | 'general';

export interface Project {
  id: string;
  name: string;
  description: string | null;
  contextBudget: number;
  maxContextMessages: number;
  summarizeTrigger: number;
  timeoutSeconds: number;
  maxRetries: number;
  enableProjectContext: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Agent {
  id: string;
  projectId: string;
  userId: string | null;
  name: string;
  kind: AgentKind;
  type: AgentType;
  command: string;
  argsTemplate: string[];
  cwd: string | null;
  avatar: string | null;
  systemPrompt: string | null;
  mcpServers: McpServerConfig[];
  createdAt: number;
}

export type MessageStatus = 'streaming' | 'done' | 'error' | 'cancelled' | 'timeout';

export interface Message {
  id: string;
  projectId: string;
  sender: string;
  senderName: string;
  content: string;
  mentions: string[];
  status: MessageStatus;
  parentId: string | null;
  retryCount: number;
  createdAt: number;
}

export interface McpServerConfig {
  name: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  category: string;
  systemPrompt: string;
  argsTemplate: string[];
  icon: string;
}

export interface AgentPreset {
  kind: AgentKind;
  type: AgentType;
  name: string;
  command: string;
  argsTemplate: string[];
  description: string;
  systemPrompt?: string;
}

export interface Summary {
  id: string;
  projectId: string;
  messageIds: string[];
  summary: string;
  tokenCount: number;
  keptMessages: number;
  createdAt: number;
}

export interface ContextUsage {
  totalMessages: number;
  kept: number;
  omitted: number;
  usedTokens: number;
  budget: number;
  truncated: boolean;
  fromSummary: boolean;
}

export type GoalStatus = 'pending' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';

export interface Subtask {
  id: string;
  description: string;
  status: 'pending' | 'done';
  completedAt?: number;
}

export interface Goal {
  id: string;
  projectId: string;
  agentId: string;
  userId: string | null;
  title: string;
  description: string;
  status: GoalStatus;
  maxRounds: number;
  currentRound: number;
  subtasks: Subtask[];
  lastMessageId: string | null;
  progressReport: string;
  createdAt: number;
  updatedAt: number;
  lastActivity: number;
}

export type StreamEvent =
  | { type: 'message_start'; projectId: string; messageId: string; sender: string; senderName: string }
  | { type: 'message_chunk'; projectId: string; messageId: string; chunk: string }
  | { type: 'message_done'; projectId: string; messageId: string; status: 'done' | 'error' | 'cancelled' | 'timeout' }
  | { type: 'message_timeout'; projectId: string; messageId: string }
  | { type: 'message_error'; projectId: string; messageId: string }
  | { type: 'message_cancelled'; projectId: string; messageId: string }
  | { type: 'summary_created'; projectId: string; summaryId: string; tokenCount: number; compressedMessages: number }
  | { type: 'goal_progress'; projectId: string; goalId: string; round: number; maxRounds: number; progress: string; subtasks: Subtask[]; status: string }
  | { type: 'goal_status_changed'; projectId: string; goalId: string; status: string }
  | { type: 'ping'; projectId: string };
