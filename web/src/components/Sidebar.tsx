import { useState } from 'react';
import type { Project } from '../types';

interface Props {
  projects: Project[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCreate: (name: string, description?: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function Sidebar({ projects, selectedId, onSelect, onCreate, onDelete }: Props) {
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onCreate(name.trim(), description.trim() || undefined);
      setName('');
      setDescription('');
      setShowNew(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <h1>Relay</h1>
        <button className="btn-icon" onClick={() => setShowNew((v) => !v)} title="新建项目">+</button>
      </div>

      {showNew && (
        <form className="new-project" onSubmit={submit}>
          <input
            autoFocus
            placeholder="项目名"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
          />
          <input
            placeholder="简介（可选）"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={busy}
          />
          <div className="row">
            <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
              创建
            </button>
            <button type="button" className="btn-ghost" onClick={() => setShowNew(false)}>
              取消
            </button>
          </div>
        </form>
      )}

      <ul className="project-list">
        {projects.length === 0 && (
          <li className="empty-hint">还没有项目，点击 + 创建一个</li>
        )}
        {projects.map((p) => (
          <li
            key={p.id}
            className={`project-item ${selectedId === p.id ? 'active' : ''}`}
            onClick={() => onSelect(p.id)}
          >
            <div className="project-name">{p.name}</div>
            {p.description && <div className="project-desc">{p.description}</div>}
            <button
              className="btn-trash"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(p.id);
              }}
              title="删除"
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
