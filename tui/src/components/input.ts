import * as readline from 'node:readline';

export interface AgentInfo {
  id: string;
  name: string;
}

export class InputHandler {
  private rl: readline.Interface;
  private history: string[] = [];
  private historyIndex = -1;
  private currentInput = '';
  private agents: AgentInfo[] = [];
  private submitCallback: ((line: string) => void) | null = null;
  private renderCallback: (() => void) | null = null;
  private completerMode: 'agent' | 'none' = 'none';
  private completerChoices: string[] = [];
  private completerIndex = 0;
  private pendingLine = '';

  constructor() {
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      completer: this.completer.bind(this),
    });

    this.rl.on('line', this.handleLine.bind(this));
    this.rl.on('SIGINT', this.handleSigint.bind(this));

    this.rl.on('keypress', (_s, key) => {
      if (key.name === 'tab' && this.completerMode === 'agent') {
        this.applyNextCompletion();
      }
      if ((key.name === 'up' || key.name === 'down') && this.currentInput === '') {
        if (key.name === 'up' && this.historyIndex < this.history.length - 1) {
          this.historyIndex++;
          this.currentInput = this.history[this.history.length - 1 - this.historyIndex] ?? '';
        } else if (key.name === 'down') {
          if (this.historyIndex > 0) {
            this.historyIndex--;
            this.currentInput = this.history[this.history.length - 1 - this.historyIndex] ?? '';
          } else {
            this.historyIndex = -1;
            this.currentInput = '';
          }
        }
        this.rl.write(null, { name: 'backspace' });
        this.rl.write(null, { name: 'delete' });
        for (const ch of this.currentInput) {
          this.rl.write(ch);
        }
        if (this.renderCallback) this.renderCallback();
      }
      if (key.ctrl && key.name === 'c') {
        this.handleSigint();
      }
    });
  }

  setAgents(agents: AgentInfo[]): void {
    this.agents = agents;
  }

  onSubmit(cb: (line: string) => void): void {
    this.submitCallback = cb;
  }

  onRender(cb: () => void): void {
    this.renderCallback = cb;
  }

  private completer(line: string): [string[], string] {
    if (this.completerMode !== 'agent') return [[], line];

    const atIdx = line.lastIndexOf('@');
    if (atIdx === -1) return [[], line];

    const partial = line.slice(atIdx + 1).toLowerCase();
    const matches = this.agents
      .filter((a) => a.name.toLowerCase().startsWith(partial))
      .map((a) => a.name);

    if (matches.length === 1 && matches[0].toLowerCase() === partial) {
      return [[], line];
    }

    return [matches, line.slice(atIdx + 1)];
  }

  private applyNextCompletion(): void {
    if (!this.completerChoices.length) return;
    this.completerIndex = (this.completerIndex + 1) % this.completerChoices.length;
    const choice = this.completerChoices[this.completerIndex];
    const atIdx = this.currentInput.lastIndexOf('@');
    const afterAt = this.currentInput.slice(atIdx + 1);

    for (let i = 0; i < afterAt.length; i++) {
      this.rl.write(null, { name: 'backspace' });
    }
    this.rl.write(choice + ' ');
    this.currentInput = this.currentInput.slice(0, atIdx) + choice + ' ';
    this.completerMode = 'none';
    this.completerChoices = [];
    if (this.renderCallback) this.renderCallback();
  }

  private handleLine(raw: string): void {
    const line = raw.trimEnd();

    if (line.startsWith('@')) {
      const atIdx = line.lastIndexOf('@');
      const partial = line.slice(atIdx + 1);
      const matches = this.agents
        .filter((a) => a.name.toLowerCase().startsWith(partial.toLowerCase()))
        .map((a) => a.name);

      if (matches.length > 0) {
        const chosen = matches[0];
        const completed = line.slice(0, atIdx) + chosen + ' ';
        this.rl.write(null, { name: 'delete' });
        for (const ch of completed) {
          this.rl.write(ch);
        }
        this.currentInput = completed;
        if (this.renderCallback) this.renderCallback();
        return;
      }
    }

    if (line.trim()) {
      this.history.unshift(line);
      if (this.history.length > 100) this.history.pop();
    }
    this.historyIndex = -1;

    if (this.submitCallback && line.trim()) {
      this.submitCallback(line.trim());
    }

    this.currentInput = '';
    if (this.renderCallback) this.renderCallback();
  }

  private handleSigint(): void {
    console.log('\n\x1b[2m(quit)\x1b[0m');
    this.rl.close();
    process.exit(0);
  }

  getCurrentInput(): string {
    return this.currentInput;
  }

  getCursorPosition(): number {
    return this.currentInput.length;
  }

  close(): void {
    this.rl.close();
  }
}
