import { useEffect, useRef, useState } from 'react';
import type { StreamEvent } from './types';
import { getStoredToken } from './auth';

export type StreamStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed';

export interface StreamHandlers {
  onMessageStart: (event: Extract<StreamEvent, { type: 'message_start' }>) => void;
  onMessageChunk: (event: Extract<StreamEvent, { type: 'message_chunk' }>) => void;
  onMessageDone: (event: Extract<StreamEvent, { type: 'message_done' }>) => void;
  onMessageCancelled: (event: Extract<StreamEvent, { type: 'message_cancelled' }>) => void;
  onMessageTimeout?: (event: Extract<StreamEvent, { type: 'message_timeout' }>) => void;
  onMessageError?: (event: Extract<StreamEvent, { type: 'message_error' }>) => void;
  onGoalProgress?: (event: Extract<StreamEvent, { type: 'goal_progress' }>) => void;
  onGoalStatusChanged?: (event: Extract<StreamEvent, { type: 'goal_status_changed' }>) => void;
}

// Exponential backoff: 1s, 2s, 4s, 8s, 16s, 30s (capped)
const BACKOFF_STEPS_MS = [1000, 2000, 4000, 8000, 16000, 30000];

function backoffFor(attempt: number): number {
  return BACKOFF_STEPS_MS[Math.min(attempt, BACKOFF_STEPS_MS.length - 1)];
}

export interface UseStreamResult {
  status: StreamStatus;
  /** current reconnect attempt (0 when connected, 1+ during backoff) */
  reconnectAttempt: number;
  /** manually close the stream and stop reconnecting */
  close: () => void;
}

export function useStream(projectId: string | null, handlers: StreamHandlers): UseStreamResult {
  const [status, setStatus] = useState<StreamStatus>(projectId ? 'connecting' : 'closed');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const manuallyClosedRef = useRef(false);
  const esRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!projectId) {
      setStatus('closed');
      return;
    }
    manuallyClosedRef.current = false;
    setStatus('connecting');
    setReconnectAttempt(0);

    let attempt = 0;

    const connect = () => {
      if (manuallyClosedRef.current) return;
      // EventSource cannot set custom headers, so we pass the JWT via the
      // `?token=` query parameter. Server-side stream middleware accepts
      // this as a fallback when the Authorization header is missing.
      const token = getStoredToken() ?? '';
      const url = token
        ? `/projects/${projectId}/stream?token=${encodeURIComponent(token)}`
        : `/projects/${projectId}/stream`;
      const es = new EventSource(url);
      esRef.current = es;

      es.addEventListener('open', () => {
        if (manuallyClosedRef.current) return;
        attempt = 0;
        setReconnectAttempt(0);
        setStatus('connected');
      });

      es.addEventListener('error', () => {
        if (manuallyClosedRef.current) return;
        // EventSource is in CONNECTING (auto-reconnect) or CLOSED state.
        // We always tear down and reconnect ourselves with our own backoff
        // so the UI can show "reconnecting…" and we can cap the delay.
        es.close();
        esRef.current = null;
        const delay = backoffFor(attempt);
        attempt += 1;
        setReconnectAttempt(attempt);
        setStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      });

      const parse = <T extends StreamEvent>(e: MessageEvent): T => JSON.parse(e.data) as T;

      es.addEventListener('message_start', (e) => handlers.onMessageStart(parse<Extract<StreamEvent, { type: 'message_start' }>>(e as MessageEvent)));
      es.addEventListener('message_chunk', (e) => handlers.onMessageChunk(parse<Extract<StreamEvent, { type: 'message_chunk' }>>(e as MessageEvent)));
      es.addEventListener('message_done', (e) => handlers.onMessageDone(parse<Extract<StreamEvent, { type: 'message_done' }>>(e as MessageEvent)));
      es.addEventListener('message_cancelled', (e) => handlers.onMessageCancelled(parse<Extract<StreamEvent, { type: 'message_cancelled' }>>(e as MessageEvent)));
      if (handlers.onMessageTimeout) {
        es.addEventListener('message_timeout', (e) => handlers.onMessageTimeout!(parse<Extract<StreamEvent, { type: 'message_timeout' }>>(e as MessageEvent)));
      }
      if (handlers.onMessageError) {
        es.addEventListener('message_error', (e) => handlers.onMessageError!(parse<Extract<StreamEvent, { type: 'message_error' }>>(e as MessageEvent)));
      }
      if (handlers.onGoalProgress) {
        es.addEventListener('goal_progress', (e) => handlers.onGoalProgress!(parse<Extract<StreamEvent, { type: 'goal_progress' }>>(e as MessageEvent)));
      }
      if (handlers.onGoalStatusChanged) {
        es.addEventListener('goal_status_changed', (e) => handlers.onGoalStatusChanged!(parse<Extract<StreamEvent, { type: 'goal_status_changed' }>>(e as MessageEvent)));
      }
    };

    connect();

    return () => {
      manuallyClosedRef.current = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      setStatus('closed');
      setReconnectAttempt(0);
    };
    // We intentionally exclude `handlers` — handlers are expected to be stable
    // (App.tsx wires them via useCallback or wraps the component).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const close = () => {
    manuallyClosedRef.current = true;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }
    setStatus('closed');
    setReconnectAttempt(0);
  };

  return { status, reconnectAttempt, close };
}

export function buildStreamingPlaceholder(
  projectId: string,
  event: Extract<StreamEvent, { type: 'message_start' }>,
) {
  return {
    id: event.messageId,
    projectId,
    sender: event.sender,
    senderName: event.senderName,
    content: '',
    mentions: [event.sender],
    status: 'streaming' as const,
    parentId: null,
    retryCount: 0,
    createdAt: Date.now(),
  };
}
