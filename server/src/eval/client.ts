import { setTimeout as sleep } from 'node:timers/promises';

export interface EvalAgentPreset {
  name: string;
  kind: string;
  type: string;
  command: string;
  argsTemplate: string[];
  description?: string;
  systemPrompt?: string;
}

export interface EvalAgent {
  id: string;
  name: string;
  kind: string;
  type: string;
  command: string;
  argsTemplate: string[];
}

export interface EvalMessage {
  id: string;
  projectId: string;
  sender: string;
  senderName: string;
  content: string;
  status: 'streaming' | 'done' | 'cancelled' | 'error' | 'timeout';
  parentId: string | null;
  retryCount: number;
  createdAt: number;
}

export interface EvalProject {
  id: string;
  name: string;
}

export class EvalClient {
  private token = '';
  private baseUrl: string;
  private username: string;
  private password: string;
  private project: EvalProject | null = null;
  private agentsByName = new Map<string, EvalAgent>();

  constructor(opts: { baseUrl: string; username: string; password: string }) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.username = opts.username;
    this.password = opts.password;
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const url = this.baseUrl + path;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> | undefined),
    };
    if (this.token) headers['Authorization'] = `Bearer ${this.token}`;
    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`${options.method ?? 'GET'} ${path} -> ${res.status}: ${body}`);
    }
    if (res.status === 204) return null as T;
    return (await res.json()) as T;
  }

  async ensureAuth(): Promise<void> {
    try {
      await this.request('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username: this.username, password: this.password }),
      });
    } catch (err) {
      // 409 = already registered, that's fine — we'll log in below
      if (!/-> 409/.test((err as Error).message)) throw err;
    }
    const login = await this.request<{ data: { token: string } }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: this.username, password: this.password }),
    });
    this.token = login.data.token;
  }

  async health(): Promise<{ status: string }> {
    return this.request<{ status: string }>('/health');
  }

  async getPresets(): Promise<EvalAgentPreset[]> {
    const r = await this.request<{ data: EvalAgentPreset[] }>('/agents/presets');
    return r.data;
  }

  async createProject(name: string, description?: string): Promise<EvalProject> {
    const r = await this.request<{ data: EvalProject }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    });
    this.project = r.data;
    return r.data;
  }

  getProject(): EvalProject {
    if (!this.project) throw new Error('project not created yet — call createProject() first');
    return this.project;
  }

  async listAgents(): Promise<EvalAgent[]> {
    const r = await this.request<{ data: EvalAgent[] }>(`/api/projects/${this.getProject().id}/agents`);
    return r.data;
  }

  async addAgent(spec: {
    name: string;
    kind: string;
    type?: string;
    command: string;
    argsTemplate: string[];
    description?: string;
    systemPrompt?: string;
  }): Promise<EvalAgent> {
    const r = await this.request<{ data: EvalAgent }>(`/api/projects/${this.getProject().id}/agents`, {
      method: 'POST',
      body: JSON.stringify(spec),
    });
    this.agentsByName.set(spec.name, r.data);
    return r.data;
  }

  async ensureAgentByName(agentName: string): Promise<EvalAgent> {
    if (this.agentsByName.has(agentName)) {
      return this.agentsByName.get(agentName)!;
    }
    const existing = await this.listAgents();
    const found = existing.find((a) => a.name === agentName);
    if (found) {
      this.agentsByName.set(agentName, found);
      return found;
    }
    const presets = await this.getPresets();
    const preset = presets.find((p) => p.name === agentName);
    if (!preset) throw new Error(`agent "${agentName}" not in project and no matching preset`);
    return this.addAgent({
      name: preset.name,
      kind: preset.kind,
      type: preset.type,
      command: preset.command,
      argsTemplate: preset.argsTemplate,
      description: preset.description,
      systemPrompt: preset.systemPrompt,
    });
  }

  async sendMessage(content: string, parentId: string | null = null): Promise<EvalMessage> {
    const r = await this.request<{ data: EvalMessage }>(`/api/projects/${this.getProject().id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ sender: 'user', senderName: this.username, content, parentId }),
    });
    return r.data;
  }

  async listMessages(): Promise<EvalMessage[]> {
    const r = await this.request<{ data: EvalMessage[] }>(`/api/projects/${this.getProject().id}/messages`);
    return r.data;
  }

  async pollForAgentReply(
    userMessageId: string,
    opts: { timeoutMs?: number; intervalMs?: number; agentId?: string } = {},
  ): Promise<{ agentMsg: EvalMessage; allMessages: EvalMessage[] }> {
    const timeoutMs = opts.timeoutMs ?? 60_000;
    const intervalMs = opts.intervalMs ?? 200;
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const messages = await this.listMessages();
      const candidates = messages.filter(
        (m) => m.parentId === userMessageId && (opts.agentId ? m.sender === opts.agentId : true),
      );
      const final = candidates.find((m) => m.status !== 'streaming');
      if (final) return { agentMsg: final, allMessages: messages };
      await sleep(intervalMs);
    }
    throw new Error(`polled ${timeoutMs}ms and never got a final agent message for ${userMessageId}`);
  }
}
