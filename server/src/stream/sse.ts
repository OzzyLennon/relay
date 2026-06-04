import { EventEmitter } from 'node:events';

export type StreamEvent =
  | { type: 'message_start'; projectId: string; messageId: string; sender: string; senderName: string }
  | { type: 'message_chunk'; projectId: string; messageId: string; chunk: string }
  | { type: 'message_done'; projectId: string; messageId: string; status: 'done' | 'error' | 'cancelled' | 'timeout' }
  | { type: 'message_timeout'; projectId: string; messageId: string }
  | { type: 'message_error'; projectId: string; messageId: string }
  | { type: 'message_cancelled'; projectId: string; messageId: string }
  | { type: 'summary_created'; projectId: string; summaryId: string; tokenCount: number; compressedMessages: number }
  | { type: 'goal_progress'; projectId: string; goalId: string; round: number; maxRounds: number; progress: string; subtasks: unknown[]; status: string }
  | { type: 'goal_status_changed'; projectId: string; goalId: string; status: string }
  | { type: 'ping'; projectId: string };

type Listener = (event: StreamEvent) => void;

class ProjectBus {
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(0);
  }

  subscribe(projectId: string, listener: Listener): () => void {
    const channel = `project:${projectId}`;
    this.emitter.on(channel, listener);
    return () => this.emitter.off(channel, listener);
  }

  publish(event: StreamEvent) {
    this.emitter.emit(`project:${event.projectId}`, event);
  }
}

export const projectBus = new ProjectBus();
