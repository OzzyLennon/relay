export type SseEvent =
  | { type: 'message_start'; projectId: string; messageId: string; sender: string; senderName: string }
  | { type: 'message_chunk'; projectId: string; messageId: string; content: string }
  | { type: 'message_done'; projectId: string; messageId: string; status: string }
  | { type: 'message_cancelled'; projectId: string; messageId: string }
  | { type: 'summary_created'; projectId: string; summaryId: string; tokenCount: number }
  | { type: 'ping' };

export class SseParser {
  private buffer = '';

  feed(chunk: string): SseEvent[] {
    this.buffer += chunk;
    const events: SseEvent[] = [];
    let newlineIdx: number;

    while ((newlineIdx = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, newlineIdx);
      this.buffer = this.buffer.slice(newlineIdx + 1);

      if (line.startsWith(':')) continue;

      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;

      const field = line.slice(0, colonIdx).trim();
      const value = line.slice(colonIdx + 1).trimStart();

      if (field === 'event' && value === 'ping') {
        events.push({ type: 'ping' });
        continue;
      }

      if (field !== 'data') continue;

      try {
        const parsed = JSON.parse(value) as SseEvent;
        events.push(parsed);
      } catch {
        // ignore parse errors
      }
    }

    return events;
  }
}

export async function* parseSseStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): AsyncGenerator<SseEvent> {
  const decoder = new TextDecoder();
  const parser = new SseParser();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    for (const event of parser.feed(chunk)) {
      yield event;
    }
  }
}
