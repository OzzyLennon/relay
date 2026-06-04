import { useEffect, useRef, useState, useCallback, useLayoutEffect } from 'react';
import type { Message, ContextUsage, Summary } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface Props {
  messages: Message[];
  contextUsage: ContextUsage | null;
  summaries: Summary[];
  onCancel: (messageId: string) => void;
  onReply?: (messageId: string) => void;
}

// Threshold (px) for considering the user "at the bottom" of the scroll area.
const STICK_TO_BOTTOM_PX = 32;

function buildMessageTree(messages: Message[]) {
  const childrenMap = new Map<string | null, Message[]>();
  for (const m of messages) {
    const p = m.parentId ?? null;
    if (!childrenMap.has(p)) childrenMap.set(p, []);
    childrenMap.get(p)!.push(m);
  }
  return { childrenMap, rootMessages: childrenMap.get(null) ?? [] };
}

export function ChatView({ messages, contextUsage, summaries, onCancel, onReply }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [collapsedThreads, setCollapsedThreads] = useState<Set<string>>(new Set());
  const [stickToBottom, setStickToBottom] = useState(true);
  const [unseenCount, setUnseenCount] = useState(0);
  const prevMsgCountRef = useRef(messages.length);

  // Track whether the user is at the bottom; update on scroll.
  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom <= STICK_TO_BOTTOM_PX;
    setStickToBottom(atBottom);
    if (atBottom) setUnseenCount(0);
  }, []);

  // Auto-scroll on new content iff user is at the bottom.
  // useLayoutEffect so the scroll happens before paint (no visible jump).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (stickToBottom) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, stickToBottom]);

  // Count messages that arrived while the user was scrolled away.
  useEffect(() => {
    if (!stickToBottom && messages.length > prevMsgCountRef.current) {
      setUnseenCount((c) => c + (messages.length - prevMsgCountRef.current));
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length, stickToBottom]);

  const jumpToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setStickToBottom(true);
    setUnseenCount(0);
  }, []);

  const { childrenMap, rootMessages } = buildMessageTree(messages);

  function toggleThread(msgId: string) {
    setCollapsedThreads((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) next.delete(msgId);
      else next.add(msgId);
      return next;
    });
  }

  function renderMessage(m: Message, depth: number): React.ReactNode {
    const isUser = m.sender === 'user';
    const isStreaming = m.status === 'streaming';
    const isError = m.status === 'error';
    const isTimeout = m.status === 'timeout';
    const isCancelled = m.status === 'cancelled';
    const children = childrenMap.get(m.id) ?? [];
    const hasChildren = children.length > 0;
    const isCollapsed = collapsedThreads.has(m.id);

    return (
      <div key={m.id}>
        <div
          className={`msg ${isUser ? 'user' : 'agent'} ${m.parentId !== null ? 'branch' : ''}`}
          style={{ marginLeft: depth > 0 ? 16 : 0 }}
        >
          <div className="msg-avatar">{m.senderName.slice(0, 1).toUpperCase()}</div>
          <div className="msg-body">
            <div className="msg-meta">
              <span className="msg-name">{m.senderName}</span>
              {m.parentId !== null && (
                <span className="msg-branch-badge" title={`回复消息 ${m.parentId}`}>↳ 分支</span>
              )}
              {isStreaming && (
                <>
                  <span className="msg-streaming"><span className="msg-streaming-dot" /> 正在输入</span>
                  {!isUser && (
                    <button
                      className="btn-cancel"
                      onClick={() => onCancel(m.id)}
                      title="取消"
                    >
                      取消
                    </button>
                  )}
                </>
              )}
              {isTimeout && <span className="msg-timeout">⏱ 超时</span>}
              {isError && <span className="msg-error">✗ 失败</span>}
              {isCancelled && <span className="msg-cancelled">⊘ 已取消</span>}
              {m.retryCount > 0 && <span className="msg-retry-count">retry {m.retryCount}</span>}
              {!isStreaming && onReply && (
                <button
                  className="btn-reply"
                  onClick={() => onReply(m.id)}
                  title="回复此消息（创建分支）"
                >
                  ↩
                </button>
              )}
              {hasChildren && (
                <button
                  className="btn-collapse"
                  onClick={() => toggleThread(m.id)}
                  title={isCollapsed ? '展开分支' : '折叠分支'}
                >
                  {isCollapsed ? `▶ ${children.length} 条回复` : '▼'}
                </button>
              )}
            </div>
            <div className="msg-content">
              {m.content ? (
                <MarkdownRenderer
                  content={m.content}
                  streaming={isStreaming}
                />
              ) : (
                <span className="placeholder">
                  {isError || isTimeout ? 'agent 出错了' : isCancelled ? '已取消' : '思考中...'}
                </span>
              )}
            </div>
          </div>
        </div>
        {hasChildren && !isCollapsed && children.map((child) => renderMessage(child, depth + 1))}
      </div>
    );
  }

  return (
    <div className="chat-view" ref={scrollRef} onScroll={handleScroll}>
      {messages.length === 0 && (
        <div className="chat-empty">
          <p>还没有消息。试试用 @ 提一个 agent：</p>
          <p className="example">@claude 帮我调研一下 2026 年 AI for Science 的最新进展</p>
        </div>
      )}
      {contextUsage && contextUsage.omitted > 0 && (
        <div className={`context-banner ${contextUsage.fromSummary ? 'from-summary' : ''}`}>
          {contextUsage.fromSummary ? (
            <span>已自动压缩 <strong>{summaries.length}</strong> 次，约 <strong>{contextUsage.omitted}</strong> 条消息已转为摘要。</span>
          ) : (
            <span>超出 <strong>{contextUsage.budget.toLocaleString()}</strong> token 预算，会省略 <strong>{contextUsage.omitted}</strong> 条最早的消息。</span>
          )}
        </div>
      )}
      {rootMessages.map((m) => renderMessage(m, 0))}
      {!stickToBottom && unseenCount > 0 && (
        <button className="jump-to-bottom" onClick={jumpToBottom} type="button">
          ↓ {unseenCount} 条新消息
        </button>
      )}
    </div>
  );
}
