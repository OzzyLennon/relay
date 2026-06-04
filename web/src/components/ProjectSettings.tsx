import { useState } from 'react';
import type { Project } from '../types';

interface Props {
  project: Project;
  onSave: (input: {
    name?: string;
    description?: string;
    contextBudget?: number;
    maxContextMessages?: number;
    summarizeTrigger?: number;
    timeoutSeconds?: number;
    maxRetries?: number;
    enableProjectContext?: boolean;
  }) => Promise<void>;
  onClose: () => void;
}

const BUDGET_PRESETS = [4000, 8000, 16000, 32000, 64000, 128000];
const TRIGGER_PRESETS = [
  { label: '关闭', value: 0 },
  { label: '70%', value: 0.7 },
  { label: '80%', value: 0.8 },
  { label: '90%', value: 0.9 },
];
const TIMEOUT_PRESETS = [
  { label: '30s', value: 30 },
  { label: '60s', value: 60 },
  { label: '120s', value: 120 },
  { label: '300s', value: 300 },
];

export function ProjectSettings({ project, onSave, onClose }: Props) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? '');
  const [budget, setBudget] = useState(project.contextBudget);
  const [maxMessages, setMaxMessages] = useState(project.maxContextMessages);
  const [summarizeTrigger, setSummarizeTrigger] = useState(project.summarizeTrigger);
  const [timeoutSeconds, setTimeoutSeconds] = useState(project.timeoutSeconds);
  const [maxRetries, setMaxRetries] = useState(project.maxRetries);
  const [enableProjectContext, setEnableProjectContext] = useState(project.enableProjectContext);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onSave({
        name: name.trim() || undefined,
        description: description.trim() || undefined,
        contextBudget: budget,
        maxContextMessages: maxMessages,
        summarizeTrigger,
        timeoutSeconds,
        maxRetries,
        enableProjectContext,
      });
      onClose();
    } finally {
      setBusy(false);
    }
  }

  const triggerPct = Math.round(summarizeTrigger * 100);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <h3>项目设置</h3>
          <button className="btn-icon" onClick={onClose}>×</button>
        </header>

        <form onSubmit={submit} className="add-form">
          <label>
            <span>项目名</span>
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            <span>简介</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>

          <div className="section-label" style={{ marginTop: 12 }}>上下文窗口</div>

          <label>
            <span>预算 tokens — <strong>{budget.toLocaleString()}</strong></span>
            <input
              type="range" min={1024} max={200000} step={1024} value={budget}
              onChange={(e) => setBudget(parseInt(e.target.value, 10))}
            />
            <div className="budget-presets">
              {BUDGET_PRESETS.map((p) => (
                <button key={p} type="button" className={`btn-chip ${budget === p ? 'active' : ''}`} onClick={() => setBudget(p)}>
                  {p >= 1000 ? `${p / 1000}k` : p}
                </button>
              ))}
            </div>
          </label>

          <label>
            <span>最多保留消息条数 — <strong>{maxMessages}</strong></span>
            <input
              type="range" min={2} max={200} step={1} value={maxMessages}
              onChange={(e) => setMaxMessages(parseInt(e.target.value, 10))}
            />
          </label>

          <div className="section-label" style={{ marginTop: 12 }}>摘要压缩</div>

          <label>
            <span>
              自动压缩阈值 — <strong>{summarizeTrigger === 0 ? '关闭' : `${triggerPct}%`}</strong>
              {summarizeTrigger > 0 && <span className="label-hint">（用量达到 {triggerPct}% 时触发）</span>}
            </span>
            <input
              type="range" min={0} max={1} step={0.05} value={summarizeTrigger}
              onChange={(e) => setSummarizeTrigger(parseFloat(e.target.value))}
            />
            <div className="budget-presets">
              {TRIGGER_PRESETS.map((p) => (
                <button key={p.value} type="button" className={`btn-chip ${summarizeTrigger === p.value ? 'active' : ''}`} onClick={() => setSummarizeTrigger(p.value)}>
                  {p.label}
                </button>
              ))}
            </div>
          </label>

          <div className="section-label" style={{ marginTop: 12 }}>Agent 运行</div>

          <label className="toggle-row">
            <span>
              为 coding 类 agent 注入项目上下文
              <p className="hint" style={{ marginTop: 2 }}>
                coding agent 运行前自动收集 git 状态、文件结构、项目依赖等信息，拼到 prompt 顶部
              </p>
            </span>
            <div className={`toggle ${enableProjectContext ? 'on' : ''}`} onClick={() => setEnableProjectContext((v) => !v)}>
              <div className="toggle-thumb" />
            </div>
          </label>

          <label>
            <span>
              单次运行超时 — <strong>{timeoutSeconds >= 60 ? `${timeoutSeconds / 60}min` : `${timeoutSeconds}s`}</strong>
            </span>
            <input
              type="range" min={5} max={600} step={5} value={timeoutSeconds}
              onChange={(e) => setTimeoutSeconds(parseInt(e.target.value, 10))}
            />
            <div className="budget-presets">
              {TIMEOUT_PRESETS.map((p) => (
                <button key={p.value} type="button" className={`btn-chip ${timeoutSeconds === p.value ? 'active' : ''}`} onClick={() => setTimeoutSeconds(p.value)}>
                  {p.label}
                </button>
              ))}
            </div>
          </label>

          <label>
            <span>失败重试次数 — <strong>{maxRetries}</strong> 次（指数退避）</span>
            <input
              type="range" min={0} max={5} step={1} value={maxRetries}
              onChange={(e) => setMaxRetries(parseInt(e.target.value, 10))}
            />
            <p className="hint" style={{ marginTop: 4 }}>
              超时或非零退出码时自动重试，最多 <strong>{maxRetries}</strong> 次，每次间隔翻倍
              （1→2→4→... 秒）。设为 0 则不重试。
            </p>
          </label>

          <div className="row" style={{ marginTop: 16 }}>
            <button type="button" className="btn-ghost" onClick={onClose}>取消</button>
            <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>保存</button>
          </div>
        </form>
      </div>
    </div>
  );
}
