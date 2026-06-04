import type { Project, Agent, Message, AgentPreset, ContextUsage, Summary, AgentType, Goal, Skill, McpServerConfig } from './types';
import { getStoredToken, clearAuth } from './auth';

class ApiError extends Error {
  constructor(public status: number, public body: unknown) {
    super(typeof body === 'object' && body && 'detail' in body ? String((body as { detail: unknown }).detail) : `API error ${status}`);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined ?? {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (res.status === 401) clearAuth();
    throw new ApiError(res.status, body);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  listProjects: () => request<{ data: Project[] }>('/api/projects').then((r) => r.data),
  getProject: (id: string) => request<{ data: Project }>(`/api/projects/${id}`).then((r) => r.data),
  createProject: (input: { name: string; description?: string }) =>
    request<{ data: Project }>('/api/projects', { method: 'POST', body: JSON.stringify(input) }).then((r) => r.data),
  updateProject: (
    id: string,
    input: {
      name?: string;
      description?: string;
      contextBudget?: number;
      maxContextMessages?: number;
      summarizeTrigger?: number;
      timeoutSeconds?: number;
      maxRetries?: number;
      enableProjectContext?: boolean;
    },
  ) => request<{ data: Project }>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(input) }).then((r) => r.data),
  deleteProject: (id: string) => request<void>(`/api/projects/${id}`, { method: 'DELETE' }),
  getContextUsage: (id: string) =>
    request<{ data: ContextUsage }>(`/api/projects/${id}/context-usage`).then((r) => r.data),

  listAgents: (projectId: string) =>
    request<{ data: Agent[] }>(`/api/projects/${projectId}/agents`).then((r) => r.data),
  createAgent: (
    projectId: string,
    input: {
      name: string;
      kind: Agent['kind'];
      type?: Agent['type'];
      command: string;
      argsTemplate: string[];
      cwd?: string | null;
      systemPrompt?: string | null;
      mcpServers?: McpServerConfig[];
      skillIds?: string[];
    },
  ) => request<{ data: Agent }>(`/api/projects/${projectId}/agents`, { method: 'POST', body: JSON.stringify(input) }).then((r) => r.data),
  updateAgent: (
    projectId: string,
    agentId: string,
    input: {
      name?: string;
      type?: Agent['type'] | null;
      command?: string;
      argsTemplate?: string[];
      cwd?: string | null;
      systemPrompt?: string | null;
      mcpServers?: McpServerConfig[] | null;
    },
  ) => request<{ data: Agent }>(`/api/projects/${projectId}/agents/${agentId}`, { method: 'PATCH', body: JSON.stringify(input) }).then((r) => r.data),
  deleteAgent: (projectId: string, agentId: string) =>
    request<void>(`/api/projects/${projectId}/agents/${agentId}`, { method: 'DELETE' }),

  listMessages: (projectId: string) =>
    request<{ data: Message[] }>(`/api/projects/${projectId}/messages`).then((r) => r.data),
  sendMessage: (projectId: string, input: { content: string; mentions?: string[]; parentId?: string | null }) =>
    request<{ data: Message }>(`/api/projects/${projectId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ sender: 'user', senderName: 'You', ...input }),
    }).then((r) => r.data),
  cancelMessage: (projectId: string, messageId: string) =>
    request<{ data: { cancelled: boolean; reason?: string } }>(
      `/api/projects/${projectId}/messages/${messageId}`,
      { method: 'DELETE' },
    ).then((r) => r.data),

  listPresets: () => request<{ data: AgentPreset[] }>('/agents/presets').then((r) => r.data),

  listSummaries: (projectId: string) =>
    request<{ data: Summary[] }>(`/api/projects/${projectId}/summaries`).then((r) => r.data),
  latestSummary: (projectId: string) =>
    request<{ data: Summary | null }>(`/api/projects/${projectId}/summaries/latest`).then((r) => r.data),

  classify: (projectId: string, content: string) =>
    request<{
      data: {
        type: AgentType | null;
        reason: string;
        recommendedAgents: Array<{ name: string; type: AgentType }>;
      };
    }>(`/api/projects/${projectId}/classify?content=${encodeURIComponent(content)}`).then((r) => r.data),

  listGoals: (projectId: string) =>
    request<{ data: Goal[] }>(`/api/projects/${projectId}/goals`).then((r) => r.data),
  getGoal: (projectId: string, goalId: string) =>
    request<{ data: Goal }>(`/api/projects/${projectId}/goals/${goalId}`).then((r) => r.data),
  createGoal: (
    projectId: string,
    input: { agentId: string; title: string; description: string; maxRounds?: number },
  ) =>
    request<{ data: Goal }>(`/api/projects/${projectId}/goals`, {
      method: 'POST',
      body: JSON.stringify(input),
    }).then((r) => r.data),
  startGoal: (projectId: string, goalId: string) =>
    request<{ data: Goal }>(`/api/projects/${projectId}/goals/${goalId}/start`, { method: 'POST' }).then((r) => r.data),
  pauseGoal: (projectId: string, goalId: string) =>
    request<{ data: Goal }>(`/api/projects/${projectId}/goals/${goalId}/pause`, { method: 'POST' }).then((r) => r.data),
  cancelGoal: (projectId: string, goalId: string) =>
    request<{ data: Goal }>(`/api/projects/${projectId}/goals/${goalId}/cancel`, { method: 'POST' }).then((r) => r.data),
  deleteGoal: (projectId: string, goalId: string) =>
    request<void>(`/api/projects/${projectId}/goals/${goalId}`, { method: 'DELETE' }),

  listSkills: () =>
    request<{ data: Skill[] }>('/api/skills').then((r) => r.data),
};

export { ApiError };
