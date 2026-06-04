import { useState, useEffect } from 'react';
import type { Project, Agent, Goal, Subtask } from '../types';
import { api } from '../api';

interface Props {
  project: Project;
  agents: Agent[];
  onClose: () => void;
  onGoalUpdate?: (goal: Goal) => void;
}

type Tab = 'list' | 'create';

function StatusBadge({ status }: { status: Goal['status'] }) {
  const map: Record<Goal['status'], string> = {
    pending: 'badge-neutral',
    running: 'badge-success',
    paused: 'badge-warning',
    completed: 'badge-neutral',
    failed: 'badge-error',
    cancelled: 'badge-neutral',
  };
  const labels: Record<Goal['status'], string> = {
    pending: '⏳ 待启动',
    running: '🔄 运行中',
    paused: '⏸ 已暂停',
    completed: '✅ 已完成',
    failed: '❌ 失败',
    cancelled: '⊘ 已取消',
  };
  return <span className={`badge ${map[status]}`}>{labels[status]}</span>;
}

function SubtaskItem({ subtask }: { subtask: Subtask }) {
  return (
    <div className={`subtask-item ${subtask.status === 'done' ? 'subtask-done' : ''}`}>
      <span className="subtask-check">{subtask.status === 'done' ? '☑' : '☐'}</span>
      <span className="subtask-desc">{subtask.description}</span>
    </div>
  );
}

function GoalCard({ goal, agents, projectId, onUpdate, onDelete }: {
  goal: Goal;
  agents: Agent[];
  projectId: string;
  onUpdate: (goal: Goal) => void;
  onDelete: (id: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const agent = agents.find((a) => a.id === goal.agentId);

  async function start() {
    setLoading(true);
    try { const g = await api.startGoal(projectId, goal.id); onUpdate(g); }
    finally { setLoading(false); }
  }
  async function pause() {
    setLoading(true);
    try { const g = await api.pauseGoal(projectId, goal.id); onUpdate(g); }
    finally { setLoading(false); }
  }
  async function cancel() {
    if (!confirm('确定取消这个 Goal？')) return;
    setLoading(true);
    try { const g = await api.cancelGoal(projectId, goal.id); onUpdate(g); }
    finally { setLoading(false); }
  }
  async function remove() {
    if (!confirm('删除这个 Goal？')) return;
    setLoading(true);
    try { await api.deleteGoal(projectId, goal.id); onDelete(goal.id); }
    finally { setLoading(false); }
  }

  const isRunning = goal.status === 'running';
  const isPending = goal.status === 'pending';
  const isPaused = goal.status === 'paused';
  const isDone = goal.status === 'completed' || goal.status === 'cancelled' || goal.status === 'failed';

  return (
    <div className="goal-card">
      <div className="goal-card-header">
        <div className="goal-title-row">
          <span className="goal-title">{goal.title}</span>
          <StatusBadge status={goal.status} />
        </div>
        <div className="goal-meta">
          <span>Agent: {agent?.name ?? goal.agentId}</span>
          <span>轮次: {goal.currentRound} / {goal.maxRounds}</span>
        </div>
      </div>

      {goal.description && (
        <p className="goal-desc">{goal.description}</p>
      )}

      {goal.progressReport && (
        <div className="goal-progress">
          <span className="goal-progress-label">📋 进度:</span>
          <span className="goal-progress-text">{goal.progressReport}</span>
        </div>
      )}

      {goal.subtasks.length > 0 && (
        <div className="goal-subtasks">
          <span className="goal-subtasks-label">📋 子目标 ({goal.subtasks.filter(s => s.status === 'done').length}/{goal.subtasks.length})</span>
          {goal.subtasks.map((s) => (
            <SubtaskItem key={s.id} subtask={s} />
          ))}
        </div>
      )}

      <div className="goal-actions">
        {isPending && (
          <button className="btn-goal btn-start" onClick={start} disabled={loading}>▶ 启动</button>
        )}
        {isRunning && (
          <>
            <button className="btn-goal btn-pause" onClick={pause} disabled={loading}>⏸ 暂停</button>
            <button className="btn-goal btn-cancel" onClick={cancel} disabled={loading}>⊘ 取消</button>
          </>
        )}
        {isPaused && (
          <>
            <button className="btn-goal btn-start" onClick={start} disabled={loading}>▶ 继续</button>
            <button className="btn-goal btn-cancel" onClick={cancel} disabled={loading}>⊘ 取消</button>
          </>
        )}
        {!isDone && (
          <button className="btn-goal btn-delete" onClick={remove} disabled={loading}>🗑 删除</button>
        )}
        {isDone && (
          <button className="btn-goal btn-delete" onClick={remove} disabled={loading}>🗑 删除</button>
        )}
      </div>
    </div>
  );
}

export function GoalPanel({ project, agents, onClose, onGoalUpdate }: Props) {
  const [tab, setTab] = useState<Tab>('list');
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loadingGoals, setLoadingGoals] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState(agents[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [maxRounds, setMaxRounds] = useState(10);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (agents.length > 0 && !selectedAgentId) setSelectedAgentId(agents[0].id);
  }, [agents]);

  useEffect(() => {
    loadGoals();
  }, [project.id]);

  async function loadGoals() {
    setLoadingGoals(true);
    try {
      const g = await api.listGoals(project.id);
      setGoals(g);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingGoals(false);
    }
  }

  function handleGoalUpdate(updated: Goal) {
    setGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
    onGoalUpdate?.(updated);
  }

  function handleGoalDelete(id: string) {
    setGoals((prev) => prev.filter((g) => g.id !== id));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAgentId || !title.trim()) {
      setError('请选择 Agent 并填写标题');
      return;
    }
    setCreating(true);
    setError('');
    try {
      const g = await api.createGoal(project.id, {
        agentId: selectedAgentId,
        title: title.trim(),
        description: description.trim(),
        maxRounds,
      });
      setGoals((prev) => [g, ...prev]);
      setTitle('');
      setDescription('');
      setMaxRounds(10);
      setTab('list');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  }

  const runningGoals = goals.filter((g) => g.status === 'running');
  const pendingGoals = goals.filter((g) => g.status === 'pending');
  const doneGoals = goals.filter((g) => !['running', 'pending'].includes(g.status));

  return (
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal goal-panel">
        <div className="modal-header">
          <h2>🎯 Goal 模式</h2>
          <button className="btn-close" onClick={onClose}>✕</button>
        </div>

        <div className="modal-tabs">
          <button className={`tab ${tab === 'list' ? 'active' : ''}`} onClick={() => setTab('list')}>
            列表 ({goals.length})
          </button>
          <button className={`tab ${tab === 'create' ? 'active' : ''}`} onClick={() => setTab('create')}>
            + 新建 Goal
          </button>
        </div>

        <div className="modal-body">
          {tab === 'list' && (
            <div className="goal-list">
              {loadingGoals && <div className="loading">加载中...</div>}

              {!loadingGoals && goals.length === 0 && (
                <div className="goal-empty">
                  <p>还没有 Goal</p>
                  <button className="btn-primary" onClick={() => setTab('create')}>+ 新建一个 Goal</button>
                </div>
              )}

              {runningGoals.length > 0 && (
                <div className="goal-section">
                  <h3 className="goal-section-title">🔄 运行中</h3>
                  {runningGoals.map((g) => (
                    <GoalCard
                      key={g.id}
                      goal={g}
                      agents={agents}
                      projectId={project.id}
                      onUpdate={handleGoalUpdate}
                      onDelete={handleGoalDelete}
                    />
                  ))}
                </div>
              )}

              {pendingGoals.length > 0 && (
                <div className="goal-section">
                  <h3 className="goal-section-title">⏳ 待启动</h3>
                  {pendingGoals.map((g) => (
                    <GoalCard
                      key={g.id}
                      goal={g}
                      agents={agents}
                      projectId={project.id}
                      onUpdate={handleGoalUpdate}
                      onDelete={handleGoalDelete}
                    />
                  ))}
                </div>
              )}

              {doneGoals.length > 0 && (
                <div className="goal-section">
                  <h3 className="goal-section-title">已完成 / 已停止</h3>
                  {doneGoals.map((g) => (
                    <GoalCard
                      key={g.id}
                      goal={g}
                      agents={agents}
                      projectId={project.id}
                      onUpdate={handleGoalUpdate}
                      onDelete={handleGoalDelete}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'create' && (
            <form className="goal-create-form" onSubmit={handleCreate}>
              <h3>新建 Goal</h3>

              <label className="form-label">
                Agent
                <select
                  value={selectedAgentId}
                  onChange={(e) => setSelectedAgentId(e.target.value)}
                  className="form-select"
                  required
                >
                  {agents.length === 0 && <option value="">-- 先添加一个 Agent --</option>}
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>{a.name} ({a.type})</option>
                  ))}
                </select>
              </label>

              <label className="form-label">
                目标标题
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="form-input"
                  placeholder="例如：完善 API 文档"
                  maxLength={200}
                  required
                />
              </label>

              <label className="form-label">
                目标描述
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="form-textarea"
                  placeholder="详细描述你希望 agent 完成什么..."
                  maxLength={5000}
                  rows={4}
                />
              </label>

              <label className="form-label">
                最大轮数
                <input
                  type="number"
                  value={maxRounds}
                  onChange={(e) => setMaxRounds(parseInt(e.target.value) || 10)}
                  className="form-input"
                  min={1}
                  max={100}
                />
                <span className="form-hint">agent 最多打磨多少轮后自动停止</span>
              </label>

              {error && <div className="form-error">{error}</div>}

              <div className="form-actions">
                <button type="button" className="btn-secondary" onClick={() => setTab('list')}>取消</button>
                <button type="submit" className="btn-primary" disabled={creating || agents.length === 0 || !title.trim()}>
                  {creating ? '创建中...' : '创建 Goal'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
