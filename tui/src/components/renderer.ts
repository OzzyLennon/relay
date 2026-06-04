import * as readline from 'node:readline';

export interface AgentColor {
  name: string;
  fg: string;
  dim: string;
  reset: string;
}

const AGENT_COLORS: AgentColor[] = [
  { name: 'cyan', fg: '\x1b[36m', dim: '\x1b[90m', reset: '\x1b[0m' },
  { name: 'magenta', fg: '\x1b[35m', dim: '\x1b[90m', reset: '\x1b[0m' },
  { name: 'green', fg: '\x1b[32m', dim: '\x1b[32m', reset: '\x1b[0m' },
  { name: 'yellow', fg: '\x1b[33m', dim: '\x1b[33m', reset: '\x1b[0m' },
  { name: 'blue', fg: '\x1b[34m', dim: '\x1b[34m', reset: '\x1b[0m' },
  { name: 'red', fg: '\x1b[31m', dim: '\x1b[91m', reset: '\x1b[0m' },
];

function getAgentColor(index: number): AgentColor {
  return AGENT_COLORS[index % AGENT_COLORS.length];
}

export interface MessageLine {
  id: string;
  senderName: string;
  senderIsUser: boolean;
  agentIndex: number;
  content: string;
  streaming: boolean;
  status?: string;
  wrappedLines: string[];
}

export class Renderer {
  private messages: MessageLine[] = [];
  private statusText = '';
  private inputLine = '';
  private inputCursor = 0;
  private agentColorMap = new Map<string, number>();
  private agentIndexCounter = 0;
  private width = 80;

  constructor() {
    this.updateWidth();
  }

  updateWidth(): void {
    try {
      const cols = process.stdout.columns ?? 80;
      this.width = Math.max(40, cols);
    } catch {
      this.width = 80;
    }
  }

  wrapText(text: string): string[] {
    const lines: string[] = [];
    for (const rawLine of text.split('\n')) {
      if (rawLine.length <= this.width) {
        lines.push(rawLine);
        continue;
      }
      let pos = 0;
      while (pos < rawLine.length) {
        lines.push(rawLine.slice(pos, pos + this.width));
        pos += this.width;
      }
    }
    return lines.length ? lines : [''];
  }

  getAgentIndex(agentId: string): number {
    if (!this.agentColorMap.has(agentId)) {
      this.agentColorMap.set(agentId, this.agentIndexCounter++);
    }
    return this.agentColorMap.get(agentId)!;
  }

  addMessageStart(id: string, senderName: string, senderIsUser: boolean): void {
    const agentIndex = senderIsUser ? -1 : this.getAgentIndex(id);
    this.messages.push({
      id,
      senderName,
      senderIsUser,
      agentIndex,
      content: '',
      streaming: true,
      wrappedLines: [],
    });
  }

  appendChunk(id: string, chunk: string): void {
    const msg = this.messages.find((m) => m.id === id);
    if (!msg) return;
    msg.content += chunk;
    msg.wrappedLines = this.wrapText(msg.content);
  }

  finishMessage(id: string, status: string): void {
    const msg = this.messages.find((m) => m.id === id);
    if (!msg) return;
    msg.streaming = false;
    msg.status = status;
  }

  cancelMessage(id: string): void {
    this.finishMessage(id, 'cancelled');
  }

  addUserMessage(senderName: string, content: string): void {
    this.messages.push({
      id: 'user-' + Date.now(),
      senderName,
      senderIsUser: true,
      agentIndex: -1,
      content,
      streaming: false,
      wrappedLines: this.wrapText(content),
    });
  }

  setStatus(text: string): void {
    this.statusText = text;
  }

  setInputLine(line: string, cursor: number): void {
    this.inputLine = line;
    this.inputCursor = cursor;
  }

  render(): void {
    const W = this.width;
    const lines: string[] = [];

    const header = '┌─ Relay TUI ───────────────────────────────────────';
    lines.push(header.slice(0, W) + '─'.repeat(Math.max(0, W - header.length)) + '┐');

    for (const msg of this.messages) {
      if (msg.senderIsUser) {
        const label = `\x1b[1m\x1b[37m[${msg.senderName}]\x1b[0m`;
        lines.push(label);
        for (const wl of msg.wrappedLines) {
          lines.push('  ' + wl);
        }
      } else {
        const color = getAgentColor(msg.agentIndex);
        const label = `${color.fg}[${msg.senderName}]${color.reset}`;
        const statusIcon = msg.streaming
          ? `\x1b[2m...\x1b[0m `
          : msg.status === 'done'
            ? ` \x1b[32m✓\x1b[0m`
            : msg.status === 'error' || msg.status === 'timeout'
              ? ` \x1b[31m✗\x1b[0m`
              : msg.status === 'cancelled'
                ? ` \x1b[33m⊘\x1b[0m`
                : '';
        const lastLine = msg.wrappedLines[msg.wrappedLines.length - 1] ?? '';
        lines.push(`${label}${statusIcon} ${lastLine}${msg.streaming ? ' \x1b[2m█\x1b[0m' : ''}`);
        for (let i = 0; i < msg.wrappedLines.length - 1; i++) {
          lines.push('  ' + msg.wrappedLines[i]);
        }
      }
    }

    const statusLine =
      this.statusText
        ? `\x1b[36m${this.statusText}\x1b[0m`
        : '\x1b[2m(connected)\x1b[0m';
    const inputPreview =
      this.inputLine.length > W - 10
        ? '...>' + this.inputLine.slice(-(W - 10))
        : this.inputLine;

    const inputDisplay = `\x1b[1m>\x1b[0m ${inputPreview}\x1b[0m`;

    const bottom = '└' + '─'.repeat(W) + '┘';

    process.stdout.write('\x1b[2J\x1b[H');
    for (const line of lines) {
      process.stdout.write(line.slice(0, W) + '\x1b[0m\n');
    }
    process.stdout.write('\n');
    process.stdout.write(statusLine.padEnd(W) + '\n');
    process.stdout.write(bottom + '\n');
    process.stdout.write(inputDisplay);
    readline.cursorTo(process.stdout, 2 + this.inputCursor);
    process.stdout.write('\x1b[?25h');
    process.stdout.write('\x1b[2A');
  }

  clear(): void {
    this.messages = [];
    this.agentColorMap.clear();
    this.agentIndexCounter = 0;
  }
}
