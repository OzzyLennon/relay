import { useState, useEffect } from 'react';
import type { Project, Agent, AgentPreset, AgentKind, AgentType, Skill, McpServerConfig } from '../types';
import { api } from '../api';

interface Props {
  project: Project;
  agents: Agent[];
  presets: AgentPreset[];
  onAdd: (input: {
    name: string;
    kind: AgentKind;
    type: AgentType;
    command: string;
    argsTemplate: string[];
    cwd?: string;
    systemPrompt?: string;
    mcpServers?: McpServerConfig[];
    skillIds?: string[];
  }) => Promise<void>;
  onUpdate: (
    agentId: string,
    input: {
      name?: string;
      type?: AgentType | null;
      command?: string;
      argsTemplate?: string[];
      cwd?: string | null;
      systemPrompt?: string | null;
      mcpServers?: McpServerConfig[] | null;
    },
  ) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onClose: () => void;
}

function AgentTypeChip({ type }: { type: AgentType }) {
  return (
    <span className={`chip chip-type-${type}`}>
      {type === 'coding' ? 'coding' : 'general'}
    </span>
  );
}

function McpServerRow({ server, onRemove }: { server: McpServerConfig; onRemove: () => void }) {
  return (
    <div className="mcp-server-item">
      <span className="mcp-server-name">{server.name}</span>
      <code className="mcp-server-cmd">{server.command} {server.args?.join(' ')}</code>
      <button className="btn-link btn-sm" onClick={onRemove}>✕</button>
    </div>
  );
}

export function AgentManager({ project, agents, presets, onAdd, onUpdate, onRemove, onClose }: Props) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<AgentKind>('claude-code');
  const [agentType, setAgentType] = useState<AgentType>('coding');
  const [command, setCommand] = useState('claude');
  const [argsText, setArgsText] = useState('-p {prompt}');
  const [cwd, setCwd] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [busy, setBusy] = useState(false);

  const [skills, setSkills] = useState<Skill[]>([]);
  const [selectedSkillIds, setSelectedSkillIds] = useState<Set<string>>(new Set());

  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);
  const [editMcpServers, setEditMcpServers] = useState<McpServerConfig[]>([]);
  const [newMcpName, setNewMcpName] = useState('');
  const [newMcpCmd, setNewMcpCmd] = useState('');
  const [newMcpArgs, setNewMcpArgs] = useState('');
  const [editNewMcpName, setEditNewMcpName] = useState('');
  const [editNewMcpCmd, setEditNewMcpCmd] = useState('');
  const [editNewMcpArgs, setEditNewMcpArgs] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    api.listSkills().then(setSkills).catch(console.error);
  }, []);

  const codingAgents = agents.filter((a) => a.type === 'coding');
  const generalAgents = agents.filter((a) => a.type === 'general');

  function applyPreset(p: AgentPreset) {
    setName(p.name);
    setKind(p.kind);
    setAgentType(p.type);
    setCommand(p.command);
    setArgsText(p.argsTemplate.join(' '));
    setSystemPrompt(p.systemPrompt ?? '');
    setSelectedSkillIds(new Set());
    setMcpServers([]);
  }

  function toggleSkill(skillId: string) {
    setSelectedSkillIds((prev) => {
      const next = new Set(prev);
      if (next.has(skillId)) next.delete(skillId);
      else next.add(skillId);
      return next;
    });
  }

  function addMcpServer() {
    if (!newMcpName.trim() || !newMcpCmd.trim()) return;
    setMcpServers((prev) => [
      ...prev,
      { name: newMcpName.trim(), command: newMcpCmd.trim(), args: newMcpArgs.trim().split(/\s+/).filter(Boolean) },
    ]);
    setNewMcpName('');
    setNewMcpCmd('');
    setNewMcpArgs('');
  }

  function addEditMcpServer() {
    if (!editNewMcpName.trim() || !editNewMcpCmd.trim()) return;
    setEditMcpServers((prev) => [
      ...prev,
      { name: editNewMcpName.trim(), command: editNewMcpCmd.trim(), args: editNewMcpArgs.trim().split(/\s+/).filter(Boolean) },
    ]);
    setEditNewMcpName('');
    setEditNewMcpCmd('');
    setEditNewMcpArgs('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !command.trim()) return;
    setBusy(true);
    try {
      const argsTemplate = argsText.split(/\s+/).map((s) => s.trim()).filter(Boolean);
      await onAdd({
        name: name.trim(),
        kind,
        type: agentType,
        command: command.trim(),
        argsTemplate,
        cwd: cwd.trim() || undefined,
        systemPrompt: systemPrompt.trim() || undefined,
        mcpServers: mcpServers.length > 0 ? mcpServers : undefined,
        skillIds: selectedSkillIds.size > 0 ? Array.from(selectedSkillIds) : undefined,
      });
      setName('');
      setArgsText('-p {prompt}');
      setSystemPrompt('');
      setSelectedSkillIds(new Set());
      setMcpServers([]);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(a: Agent) {
    setEditingId(a.id);
    setEditMcpServers(a.mcpServers ?? []);
    setEditNewMcpName('');
    setEditNewMcpCmd('');
    setEditNewMcpArgs('');
  }

  function cancelEdit() {
    setEditingId(null);
    setEditMcpServers([]);
  }

  async function saveEdit(agentId: string) {
    setBusy(true);
    try {
      const argsTemplate = argsText.split(/\s+/).map((s) => s.trim()).filter(Boolean);
      await onUpdate(agentId, {
        name: name.trim(),
        type: agentType,
        command: command.trim(),
        argsTemplate,
        cwd: cwd.trim() ? cwd.trim() : null,
        systemPrompt: systemPrompt.trim() ? systemPrompt : null,
        mcpServers: editMcpServers,
      });
      setEditingId(null);
      setEditMcpServers([]);
    } finally {
      setBusy(false);
    }
  }

  function SkillPicker() {
    if (skills.length === 0) return null;
    return (
      <div className="skill-picker">
        <div className="skill-picker-label">附加技能（可选，选中的技能会自动填入 system prompt）</div>
        <div className="skill-tags">
          {skills.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`skill-tag ${selectedSkillIds.has(s.id) ? 'selected' : ''}`}
              onClick={() => toggleSkill(s.id)}
              title={s.description}
            >
              {s.icon} {s.name}
            </button>
          ))}
        </div>
      </div>
    );
  }

  function McpSection({ servers, onRemove, newMcpName, setNewMcpName, newMcpCmd, setNewMcpCmd, newMcpArgs, setNewMcpArgs, onAdd }: {
    servers: McpServerConfig[];
    onRemove: (name: string) => void;
    newMcpName: string;
    setNewMcpName: (v: string) => void;
    newMcpCmd: string;
    setNewMcpCmd: (v: string) => void;
    newMcpArgs: string;
    setNewMcpArgs: (v: string) => void;
    onAdd: () => void;
  }) {
    return (
      <div className="mcp-section">
        <div className="mcp-section-label">MCP Servers（可选）</div>
        {servers.map((s) => (
          <McpServerRow key={s.name} server={s} onRemove={() => onRemove(s.name)} />
        ))}
        <div className="mcp-add-row">
          <input
            value={newMcpName}
            onChange={(e) => setNewMcpName(e.target.value)}
            placeholder="名称（如 github）"
            className="mcp-input-name"
          />
          <input
            value={newMcpCmd}
            onChange={(e) => setNewMcpCmd(e.target.value)}
            placeholder="命令（如 npx）"
            className="mcp-input-cmd"
          />
          <input
            value={newMcpArgs}
            onChange={(e) => setNewMcpArgs(e.target.value)}
            placeholder="参数（如 -y @modelcontextprotocol/server-github）"
            className="mcp-input-args"
          />
          <button type="button" className="btn-link btn-sm" onClick={onAdd}>+ 添加</button>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal-very-wide" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <h3>管理 agent — {project.name}</h3>
          <button className="btn-icon" onClick={onClose}>×</button>
        </header>

        <div className="agent-manager-body">
          <section className="preset-section">
            <div className="section-label">从模板添加</div>
            <div className="preset-group">
              <div className="preset-group-label">coding</div>
              {presets.filter((p) => p.type === 'coding').map((p) => (
                <button key={`${p.kind}-${p.name}`} className="preset-item" onClick={() => applyPreset(p)}>
                  <strong>{p.name}</strong>
                  <span className="preset-desc">{p.description}</span>
                  <code>{p.command} {p.argsTemplate.join(' ')}</code>
                </button>
              ))}
            </div>
            <div className="preset-group">
              <div className="preset-group-label">general</div>
              {presets.filter((p) => p.type === 'general').map((p) => (
                <button key={`${p.kind}-${p.name}`} className="preset-item" onClick={() => applyPreset(p)}>
                  <strong>{p.name}</strong>
                  <span className="preset-desc">{p.description}</span>
                  <code>{p.command} {p.argsTemplate.join(' ')}</code>
                </button>
              ))}
            </div>
          </section>

          <form onSubmit={submit} className="add-form">
            <div className="section-label">自定义添加</div>
            <div className="grid-2">
              <label className="form-label">
                <span>名称（@ 提它时敲这个）</span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="claude" />
              </label>
              <div className="grid-2nested">
                <label className="form-label">
                  <span>类型</span>
                  <select value={agentType} onChange={(e) => setAgentType(e.target.value as AgentType)}>
                    <option value="coding">coding</option>
                    <option value="general">general</option>
                  </select>
                </label>
                <label className="form-label">
                  <span>运行时</span>
                  <select value={kind} onChange={(e) => setKind(e.target.value as AgentKind)}>
                    <option value="claude-code">claude-code</option>
                    <option value="codex">codex</option>
                    <option value="shell">shell</option>
                    <option value="cloud">cloud</option>
                  </select>
                </label>
              </div>
            </div>
            <label className="form-label">
              <span>命令（PATH 里的可执行文件）</span>
              <input value={command} onChange={(e) => setCommand(e.target.value)} placeholder="claude" />
            </label>
            <label className="form-label">
              <span>参数模板（用 {'{prompt}'} 占位）</span>
              <input value={argsText} onChange={(e) => setArgsText(e.target.value)} placeholder="-p {prompt}" />
            </label>
            <label className="form-label">
              <span>工作目录（可选）</span>
              <input value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="/path/to/project" />
            </label>
            <label className="form-label">
              <span>系统提示 / System prompt</span>
              <textarea
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                rows={3}
                placeholder="可选，影响 agent 行为风格"
              />
            </label>

            <SkillPicker />

            <McpSection
              servers={mcpServers}
              onRemove={(name) => setMcpServers((prev) => prev.filter((s) => s.name !== name))}
              newMcpName={newMcpName} setNewMcpName={setNewMcpName}
              newMcpCmd={newMcpCmd} setNewMcpCmd={setNewMcpCmd}
              newMcpArgs={newMcpArgs} setNewMcpArgs={setNewMcpArgs}
              onAdd={addMcpServer}
            />

            <button type="submit" className="btn-primary" disabled={busy || !name.trim() || !command.trim()}>
              {busy ? '添加中…' : '添加 agent'}
            </button>
          </form>

          <section className="current-agents">
            <div className="section-label">当前项目里的 agent</div>
            {agents.length === 0 && <p className="empty-hint">还没添加，从上方模板选一个或自定义</p>}
            {[...codingAgents, ...generalAgents].map((a) => (
              <div key={a.id} className="agent-block">
                <div className="agent-row">
                  <span className={`chip chip-${a.kind}`}>@{a.name}</span>
                  <AgentTypeChip type={a.type} />
                  {a.mcpServers?.length > 0 && (
                    <span className="chip chip-mcp">MCP ×{a.mcpServers.length}</span>
                  )}
                  <code className="agent-cmd">{a.command} {a.argsTemplate.join(' ')}</code>
                  <button className="btn-link" onClick={() => startEdit(a)}>编辑</button>
                  <button className="btn-trash" onClick={() => onRemove(a.id)}>删除</button>
                </div>
                {editingId === a.id && (
                  <div className="agent-edit-form">
                    <div className="grid-2">
                      <label className="form-label">
                        <span>名称</span>
                        <input value={name} onChange={(e) => setName(e.target.value)} />
                      </label>
                      <label className="form-label">
                        <span>类型</span>
                        <select value={agentType} onChange={(e) => setAgentType(e.target.value as AgentType)}>
                          <option value="coding">coding</option>
                          <option value="general">general</option>
                        </select>
                      </label>
                    </div>
                    <label className="form-label">
                      <span>命令</span>
                      <input value={command} onChange={(e) => setCommand(e.target.value)} />
                    </label>
                    <label className="form-label">
                      <span>参数模板</span>
                      <input value={argsText} onChange={(e) => setArgsText(e.target.value)} />
                    </label>
                    <label className="form-label">
                      <span>工作目录</span>
                      <input value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="（空 = 不修改）" />
                    </label>
                    <label className="form-label">
                      <span>系统提示</span>
                      <textarea
                        value={systemPrompt}
                        onChange={(e) => setSystemPrompt(e.target.value)}
                        rows={4}
                        placeholder="（空 = 清空 system prompt）"
                      />
                    </label>
                    <McpSection
                      servers={editMcpServers}
                      onRemove={(name) => setEditMcpServers((prev) => prev.filter((s) => s.name !== name))}
                      newMcpName={editNewMcpName} setNewMcpName={setEditNewMcpName}
                      newMcpCmd={editNewMcpCmd} setNewMcpCmd={setEditNewMcpCmd}
                      newMcpArgs={editNewMcpArgs} setNewMcpArgs={setEditNewMcpArgs}
                      onAdd={addEditMcpServer}
                    />
                    <div className="row">
                      <button className="btn-primary" disabled={busy || !name.trim() || !command.trim()} onClick={() => saveEdit(a.id)}>保存</button>
                      <button className="btn-link" onClick={cancelEdit} disabled={busy}>取消</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
