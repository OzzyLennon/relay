import { Renderer } from './renderer.js';
import { InputHandler } from './input.js';
import { type SseEvent } from './sse.js';

const BASE = process.env.HUB_BASE ?? 'http://localhost:4000';

interface Project {
  id: string;
  name: string;
  description?: string | null;
  contextBudget: number;
  maxContextMessages: number;
  summarizeTrigger: number;
  timeoutSeconds: number;
  maxRetries: number;
}

interface Agent {
  id: string;
  projectId: string;
  name: string;
  kind: string;
  command: string;
  argsTemplate: string[];
}

export class TuiApp {
  private renderer = new Renderer();
  private input = new InputHandler();
  private project: Project | null = null;
  private agents: Agent[] = [];
  private connected = false;

  async run(): Promise<void> {
    process.stdout.write('\x1b[?25l');
    process.on('SIGINT', () => this.shutdown());
    process.on('SIGTERM', () => this.shutdown());

    try {
      await this.checkServer();
      await this.selectOrCreateProject();
      await this.loadAgents();
      await this.connectSse();
      await this.loadHistory();
      this.startInput();
      this.scheduleRender();
    } catch (err) {
      this.renderer.setStatus(`error: ${err instanceof Error ? err.message : String(err)}`);
      this.renderer.render();
    }
  }

  private async checkServer(): Promise<void> {
    this.renderer.setStatus('connecting to ' + BASE + '...');
    this.renderer.render();

    const res = await fetch(BASE + '/health');
    if (!res.ok) throw new Error(`server returned ${res.status}`);
    const data = await res.json() as { status: string };
    if (data.status !== 'ok') throw new Error('server not healthy');
    this.connected = true;
    this.renderer.setStatus('connected to ' + BASE);
    this.renderer.render();
  }

  private async apiGet<T>(path: string): Promise<T> {
    const res = await fetch(BASE + path);
    if (!res.ok) throw new Error(`GET ${path} -> ${res.status}`);
    return res.json() as Promise<T>;
  }

  private async apiPost<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(BASE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`POST ${path} -> ${res.status}`);
    return res.json() as Promise<T>;
  }

  private async selectOrCreateProject(): Promise<void> {
    const data = await this.apiGet<{ data: Project[] }>('/api/projects');
    const projects = data.data;

    if (projects.length === 0) {
      this.renderer.setStatus('no projects, creating one...');
      this.renderer.render();
      const result = await this.apiPost<{ data: Project }>('/api/projects', {
        name: 'default',
        description: 'created from TUI',
      });
      this.project = result.data;
    } else {
      this.project = projects[0];
    }

    this.renderer.setStatus(`project: ${this.project!.name}`);
    this.renderer.render();
  }

  private async loadAgents(): Promise<void> {
    if (!this.project) return;
    const data = await this.apiGet<{ data: Agent[] }>(`/api/projects/${this.project.id}/agents`);
    this.agents = data.data;
    this.input.setAgents(this.agents.map((a) => ({ id: a.id, name: a.name })));
  }

  private async loadHistory(): Promise<void> {
    if (!this.project) return;
    const data = await this.apiGet<{ data: unknown[] }>(`/api/projects/${this.project.id}/messages`);
    for (const msg of data.data as Array<{
      id: string;
      sender: string;
      senderName: string;
      content: string;
      status: string;
    }>) {
      const senderIsUser = msg.sender === 'user';
      if (senderIsUser) {
        this.renderer.addUserMessage(msg.senderName, msg.content);
      } else {
        this.renderer.addMessageStart(msg.id, msg.senderName, false);
        if (msg.content) {
          this.renderer.appendChunk(msg.id, msg.content);
        }
        this.renderer.finishMessage(msg.id, msg.status);
      }
    }
    this.renderer.render();
  }

  private async connectSse(): Promise<void> {
    if (!this.project) return;

    const es = new EventSource(BASE + `/api/projects/${this.project.id}/stream`);

    es.onopen = () => {
      this.renderer.setStatus(`project: ${this.project!.name} | sse: open`);
      this.renderer.render();
    };

    es.onerror = () => {
      this.renderer.setStatus(`sse error (reconnecting...)`);
      this.renderer.render();
    };

    es.addEventListener('message_start', (e) => {
      const ev = JSON.parse(e.data) as { messageId: string; sender: string; senderName: string };
      this.renderer.addMessageStart(ev.messageId, ev.senderName, false);
      this.renderer.render();
    });

    es.addEventListener('message_chunk', (e) => {
      const ev = JSON.parse(e.data) as { messageId: string; content: string };
      this.renderer.appendChunk(ev.messageId, ev.content);
      this.renderer.render();
    });

    es.addEventListener('message_done', (e) => {
      const ev = JSON.parse(e.data) as { messageId: string; status: string };
      this.renderer.finishMessage(ev.messageId, ev.status);
      this.renderer.render();
    });

    es.addEventListener('message_cancelled', (e) => {
      const ev = JSON.parse(e.data) as { messageId: string };
      this.renderer.cancelMessage(ev.messageId);
      this.renderer.render();
    });

    es.addEventListener('summary_created', (e) => {
      const ev = JSON.parse(e.data) as { tokenCount: number };
      this.renderer.setStatus(`context summarized (${ev.tokenCount} tokens compressed)`);
      this.renderer.render();
    });
  }

  private startInput(): void {
    this.input.onSubmit(async (line: string) => {
      if (!this.project) return;

      if (line.startsWith('/agents')) {
        await this.handleAgentsCommand(line);
        return;
      }

      if (line.startsWith('/new ')) {
        await this.handleNewProject(line.slice(5).trim());
        return;
      }

      if (line.startsWith('/projects')) {
        await this.handleListProjects();
        return;
      }

      if (line.startsWith('/help')) {
        this.renderer.addUserMessage('You', line);
        this.renderer.addMessageStart('hub', 'hub', false);
        this.renderer.appendChunk(
          'hub',
          'Commands:\n' +
          '  /help              - show this help\n' +
          '  /new <name>        - create new project\n' +
          '  /projects          - list projects\n' +
          '  /agents            - list agents in current project\n' +
          '  /agents add <name> <command> [args...] - add agent\n' +
          '  @<agent> <msg>     - dispatch to agent',
        );
        this.renderer.finishMessage('hub', 'done');
        this.renderer.render();
        return;
      }

      this.renderer.addUserMessage('You', line);
      this.renderer.render();

      try {
        await this.apiPost(`/api/projects/${this.project.id}/messages`, {
          sender: 'user',
          senderName: 'tui',
          content: line,
        });
      } catch (err) {
        this.renderer.setStatus(
          `failed to send: ${err instanceof Error ? err.message : String(err)}`,
        );
        this.renderer.render();
      }
    });

    this.input.onRender(() => {
      this.renderer.setInputLine(this.input.getCurrentInput(), this.input.getCursorPosition());
      this.renderer.render();
    });
  }

  private async handleAgentsCommand(line: string): Promise<void> {
    const parts = line.split(' ');
    if (parts[1] === 'add' && parts.length >= 4) {
      const name = parts[2];
      const command = parts[3];
      const argsTemplate = parts.slice(4);
      if (!this.project) return;
      try {
        const result = await this.apiPost<{ data: Agent }>(`/api/projects/${this.project.id}/agents`, {
          name,
          kind: 'shell',
          command,
          argsTemplate,
        });
        this.agents.push(result.data);
        this.input.setAgents(this.agents.map((a) => ({ id: a.id, name: a.name })));
        this.renderer.addUserMessage('You', line);
        this.renderer.addMessageStart('hub', 'hub', false);
        this.renderer.appendChunk('hub', `agent '${name}' added (id: ${result.data.id})`);
        this.renderer.finishMessage('hub', 'done');
        this.renderer.render();
      } catch (err) {
        this.renderer.setStatus(`add agent failed: ${err instanceof Error ? err.message : String(err)}`);
        this.renderer.render();
      }
    } else {
      this.renderer.addUserMessage('You', line);
      this.renderer.addMessageStart('hub', 'hub', false);
      const agentList = this.agents
        .map((a) => `  @${a.name}  (${a.kind})  ${a.command} ${a.argsTemplate.join(' ')}`)
        .join('\n');
      this.renderer.appendChunk('hub', agentList || '  (no agents)');
      this.renderer.finishMessage('hub', 'done');
      this.renderer.render();
    }
  }

  private async handleNewProject(name: string): Promise<void> {
    if (!name) return;
    try {
      const result = await this.apiPost<{ data: Project }>('/api/projects', { name });
      this.project = result.data;
      this.agents = [];
      this.renderer.clear();
      this.renderer.setStatus(`switched to project: ${this.project.name}`);
      await this.loadAgents();
      await this.loadHistory();
      this.renderer.render();
    } catch (err) {
      this.renderer.setStatus(`create project failed: ${err instanceof Error ? err.message : String(err)}`);
      this.renderer.render();
    }
  }

  private async handleListProjects(): Promise<void> {
    this.renderer.addUserMessage('You', '/projects');
    this.renderer.addMessageStart('hub', 'hub', false);
    try {
      const data = await this.apiGet<{ data: Project[] }>('/api/projects');
      const list = data.data.map((p) => `  ${p.id}  ${p.name}`).join('\n');
      this.renderer.appendChunk('hub', list || '  (no projects)');
    } catch {
      this.renderer.appendChunk('hub', '  (failed to load)');
    }
    this.renderer.finishMessage('hub', 'done');
    this.renderer.render();
  }

  private scheduleRender(): void {
    setInterval(() => {
      this.renderer.setInputLine(
        this.input.getCurrentInput(),
        this.input.getCursorPosition(),
      );
      this.renderer.render();
    }, 500);
  }

  private shutdown(): void {
    this.input.close();
    process.stdout.write('\x1b[?25h\x1b[0m\n');
    process.exit(0);
  }
}
