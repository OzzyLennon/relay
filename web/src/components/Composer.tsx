import { useState, useRef, useEffect } from 'react';
import type { Agent, AgentType } from '../types';
import { api } from '../api';

interface ClassificationResult {
  type: AgentType | null;
  reason: string;
  recommendedAgents: Array<{ name: string; type: AgentType }>;
}

interface ReplyTarget {
  id: string;
  senderName: string;
  content: string;
}

interface Props {
  agents: Agent[];
  projectId: string;
  onSend: (content: string) => Promise<void> | void;
  replyTo?: ReplyTarget | null;
  onClearReply?: () => void;
}

export function Composer({ agents, projectId, onSend, replyTo, onClearReply }: Props) {
  const [text, setText] = useState('');
  const [showSuggest, setShowSuggest] = useState(false);
  const [suggestFilter, setSuggestFilter] = useState('');
  const [classification, setClassification] = useState<ClassificationResult | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const classifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 200) + 'px';
  }, [text]);

  useEffect(() => {
    const match = text.match(/@(\w*)$/);
    if (match) {
      setShowSuggest(true);
      setSuggestFilter(match[1].toLowerCase());
    } else {
      setShowSuggest(false);
    }

    if (classifyTimerRef.current) clearTimeout(classifyTimerRef.current);
    const trimmed = text.trim();
    const hasMention = trimmed.includes('@');
    const longEnough = trimmed.length >= 5;

    if (longEnough && !hasMention) {
      classifyTimerRef.current = setTimeout(async () => {
        try {
          const result = await api.classify(projectId, trimmed);
          setClassification(result);
        } catch {
          setClassification(null);
        }
      }, 300);
    } else {
      setClassification(null);
    }

    return () => {
      if (classifyTimerRef.current) clearTimeout(classifyTimerRef.current);
    };
  }, [text, projectId]);

  const filtered = agents.filter(
    (a) => a.name.toLowerCase().includes(suggestFilter) && a.name.toLowerCase() !== suggestFilter,
  );

  function insertMention(name: string) {
    setText((t) => t.replace(/@\w*$/, `@${name} `));
    setShowSuggest(false);
    setClassification(null);
    textareaRef.current?.focus();
  }

  async function submit() {
    if (!text.trim()) return;
    await onSend(text.trim());
    setText('');
    setClassification(null);
  }

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  const showHint = classification !== null && classification.type !== null && classification.recommendedAgents.length > 0;
  const hintAgent = showHint ? classification.recommendedAgents[0] : null;

  return (
    <div className="composer">
      {showSuggest && filtered.length > 0 && (
        <div className="suggest">
          {filtered.map((a) => (
            <button key={a.id} className="suggest-item" onClick={() => insertMention(a.name)}>
              <span className={`Kind-dot kind-${a.kind}`} />
              <span className="suggest-name">@{a.name}</span>
              <span className={`suggest-type type-${a.type}`}>{a.type}</span>
              <span className="suggest-desc">{a.command}</span>
            </button>
          ))}
        </div>
      )}

      {showHint && hintAgent && (
        <div className="classify-hint">
          <span className="classify-hint-icon">{hintAgent.type === 'coding' ? '[coding]' : '[general]'}</span>
          <span className="classify-hint-text">
            看起来像 {hintAgent.type === 'coding' ? 'coding 任务' : '一般任务'}，
            是否用 @{hintAgent.name}？
          </span>
          <button className="classify-hint-btn" onClick={() => insertMention(hintAgent.name)}>
            用 @{hintAgent.name}
          </button>
        </div>
      )}

      {replyTo && (
        <div className="reply-indicator">
          <span className="reply-label">↩ 回复 {replyTo.senderName}：</span>
          <span className="reply-preview">{replyTo.content.slice(0, 60)}{replyTo.content.length > 60 ? '...' : ''}</span>
          {onClearReply && (
            <button className="btn-clear-reply" onClick={onClearReply} title="取消回复">✕</button>
          )}
        </div>
      )}

      <textarea
        ref={textareaRef}
        rows={1}
        placeholder={agents.length ? '输入消息，用 @ 提一个 agent 来接力（Shift+Enter 换行）' : '先在右上角添加一个 agent'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        disabled={agents.length === 0}
      />
      <button className="btn-send" onClick={submit} disabled={!text.trim()}>
        发送
      </button>
    </div>
  );
}
