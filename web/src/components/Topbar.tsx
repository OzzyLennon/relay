import type { Project, Agent, ContextUsage } from '../types';
import type { StreamStatus } from '../useStream';

interface Props {
  project: Project;
  agents: Agent[];
  streamStatus: StreamStatus;
  reconnectAttempt: number;
  contextUsage: ContextUsage | null;
  goalCount: number;
  runningGoalCount: number;
  onManageAgents: () => void;
  onOpenSettings: () => void;
  onOpenGoalPanel: () => void;
}

function formatTokens(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

const STATUS_LABEL: Record<StreamStatus, string> = {
  connecting: '连接中',
  connected: '已连接',
  reconnecting: '重连中',
  closed: '未连接',
};

const STATUS_CLASS: Record<StreamStatus, string> = {
  connecting: 'connecting',
  connected: 'on',
  reconnecting: 'reconnecting',
  closed: 'off',
};

export function Topbar({
  project,
  agents,
  streamStatus,
  reconnectAttempt,
  contextUsage,
  goalCount,
  runningGoalCount,
  onManageAgents,
  onOpenSettings,
  onOpenGoalPanel,
}: Props) {
  const pct = contextUsage
    ? Math.min(100, Math.round((contextUsage.usedTokens / contextUsage.budget) * 100))
    : 0;
  const barClass = pct >= 90 ? 'critical' : pct >= 70 ? 'warn' : 'ok';

  const connTitle = streamStatus === 'reconnecting' && reconnectAttempt > 0
    ? `第 ${reconnectAttempt} 次重连中…`
    : `SSE 状态：${STATUS_LABEL[streamStatus]}`;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <h2 className="project-title">{project.name}</h2>
        {project.description && <p className="project-meta">{project.description}</p>}
      </div>
      <div className="topbar-right">
        {contextUsage && (
          <button
            className={`ctx-meter ctx-${barClass}`}
            onClick={onOpenSettings}
            title={`上下文用量：${contextUsage.usedTokens} / ${contextUsage.budget} tokens`}
          >
            <div className="ctx-bar">
              <div className={`ctx-fill ctx-fill-${barClass}`} style={{ width: `${pct}%` }} />
            </div>
            <span className="ctx-text">
              {formatTokens(contextUsage.usedTokens)} / {formatTokens(contextUsage.budget)}
              {contextUsage.fromSummary && <span className="ctx-summary-icon" title="已使用摘要压缩"> 📝</span>}
            </span>
          </button>
        )}
        <div
          className={`conn-status ${STATUS_CLASS[streamStatus]}`}
          title={connTitle}
          role="status"
          aria-live="polite"
        >
          <span className="dot" />
          <span className="conn-label">
            {STATUS_LABEL[streamStatus]}
            {streamStatus === 'reconnecting' && reconnectAttempt > 0 && (
              <span className="conn-attempt"> #{reconnectAttempt}</span>
            )}
          </span>
        </div>
        <div className="agent-chips">
          {agents.map((a) => (
            <span key={a.id} className={`chip chip-${a.kind}`} title={`${a.command} ${a.argsTemplate.join(' ')}`}>
              @{a.name}
            </span>
          ))}
        </div>
        <button className="btn-secondary" onClick={onManageAgents}>
          管理 agent ({agents.length})
        </button>
        <button className={`btn-secondary ${runningGoalCount > 0 ? 'btn-goal-active' : ''}`} onClick={onOpenGoalPanel}>
          🎯 Goal {goalCount > 0 ? `(${runningGoalCount > 0 ? `🔄 ${runningGoalCount}` : goalCount})` : ''}
        </button>
      </div>
    </header>
  );
}
