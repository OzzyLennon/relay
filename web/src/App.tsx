import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { bootstrapAuth } from './auth';
import { useStream, buildStreamingPlaceholder } from './useStream';
import type { Project, Agent, Message, AgentPreset, StreamEvent, ContextUsage, Summary, Goal, McpServerConfig } from './types';
import type { StreamHandlers } from './useStream';
import { Sidebar } from './components/Sidebar';
import { ChatView } from './components/ChatView';
import { Composer } from './components/Composer';
import { AgentManager } from './components/AgentManager';
import { Topbar } from './components/Topbar';
import { ProjectSettings } from './components/ProjectSettings';
import { GoalPanel } from './components/GoalPanel';

export function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [presets, setPresets] = useState<AgentPreset[]>([]);
  const [showAgentManager, setShowAgentManager] = useState(false);
  const [showProjectSettings, setShowProjectSettings] = useState(false);
  const [contextUsage, setContextUsage] = useState<ContextUsage | null>(null);
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [replyTo, setReplyTo] = useState<{ id: string; senderName: string; content: string } | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [showGoalPanel, setShowGoalPanel] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    bootstrapAuth()
      .then(() => setAuthReady(true))
      .catch((err: unknown) => {
        console.error('Auth bootstrap failed:', err);
        setAuthError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  useEffect(() => {
    if (!authReady) return;
    api.listProjects().then(setProjects).catch(console.error);
    api.listPresets().then(setPresets).catch(console.error);
  }, [authReady]);

  useEffect(() => {
    if (!selectedProjectId) {
      setAgents([]);
      setMessages([]);
      setContextUsage(null);
      setSummaries([]);
      setGoals([]);
      return;
    }
    api.listAgents(selectedProjectId).then(setAgents).catch(console.error);
    api.listMessages(selectedProjectId).then(setMessages).catch(console.error);
    api.getContextUsage(selectedProjectId).then(setContextUsage).catch(console.error);
    api.listSummaries(selectedProjectId).then(setSummaries).catch(console.error);
    api.listGoals(selectedProjectId).then(setGoals).catch(console.error);
  }, [selectedProjectId]);

  useEffect(() => {
    if (!selectedProjectId) return;
    const t = setTimeout(() => {
      api.getContextUsage(selectedProjectId).then(setContextUsage).catch(console.error);
      api.listSummaries(selectedProjectId).then(setSummaries).catch(console.error);
    }, 500);
    return () => clearTimeout(t);
  }, [messages.length, selectedProjectId]);

  const handleStart = useCallback((event: Extract<StreamEvent, { type: 'message_start' }>) => {
    setMessages((prev) => {
      if (prev.some((m) => m.id === event.messageId)) return prev;
      return [...prev, buildStreamingPlaceholder(event.projectId, event)];
    });
  }, []);

  const handleChunk = useCallback((event: Extract<StreamEvent, { type: 'message_chunk' }>) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === event.messageId ? { ...m, content: m.content + event.chunk } : m,
      ),
    );
  }, []);

  const handleDone = useCallback((event: Extract<StreamEvent, { type: 'message_done' }>) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === event.messageId ? { ...m, status: event.status } : m)),
    );
  }, []);

  const handleCancelled = useCallback((event: Extract<StreamEvent, { type: 'message_cancelled' }>) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === event.messageId
          ? { ...m, status: 'cancelled' as const, content: m.content + '\n[cancelled by user]\n' }
          : m,
      ),
    );
  }, []);

  const { status: streamStatus, reconnectAttempt } = useStream(selectedProjectId, {
    onMessageStart: handleStart,
    onMessageChunk: handleChunk,
    onMessageDone: handleDone,
    onMessageCancelled: handleCancelled,
    onGoalProgress: useCallback((event: NonNullable<StreamHandlers['onGoalProgress']> extends (e: infer E) => void ? E : never) => {
      setGoals((prev) => prev.map((g) =>
        g.id === event.goalId
          ? {
              ...g,
              currentRound: event.round,
              maxRounds: event.maxRounds,
              progressReport: event.progress,
              subtasks: event.subtasks as Goal['subtasks'],
              status: event.status as Goal['status'],
            }
          : g,
      ));
    }, []),
    onGoalStatusChanged: useCallback((event: NonNullable<StreamHandlers['onGoalStatusChanged']> extends (e: infer E) => void ? E : never) => {
      setGoals((prev) => prev.map((g) =>
        g.id === event.goalId ? { ...g, status: event.status as Goal['status'] } : g,
      ));
    }, []),
  });

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );

  async function handleCreateProject(name: string, description?: string) {
    const p = await api.createProject({ name, description });
    setProjects((prev) => [p, ...prev]);
    setSelectedProjectId(p.id);
  }

  async function handleDeleteProject(id: string) {
    if (!confirm('删除这个项目？所有消息和 agent 都会清空。')) return;
    await api.deleteProject(id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (selectedProjectId === id) setSelectedProjectId(null);
  }

  async function handleUpdateProject(input: {
    name?: string;
    description?: string;
    contextBudget?: number;
    maxContextMessages?: number;
    summarizeTrigger?: number;
    timeoutSeconds?: number;
    maxRetries?: number;
  }) {
    if (!selectedProjectId) return;
    const updated = await api.updateProject(selectedProjectId, input);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }

  async function handleSend(content: string) {
    if (!selectedProjectId || !content.trim()) return;
    const msg = await api.sendMessage(selectedProjectId, {
      content,
      parentId: replyTo?.id ?? null,
    });
    setMessages((prev) => [...prev, msg]);
    setReplyTo(null);
  }

  async function handleCancel(messageId: string) {
    if (!selectedProjectId) return;
    await api.cancelMessage(selectedProjectId, messageId);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, status: 'cancelled' as const, content: m.content + '\n[cancelled by user]\n' }
          : m,
      ),
    );
  }

  async function handleAddAgent(input: {
    name: string;
    kind: Agent['kind'];
    type: Agent['type'];
    command: string;
    argsTemplate: string[];
    cwd?: string;
    systemPrompt?: string;
    mcpServers?: McpServerConfig[];
    skillIds?: string[];
  }) {
    if (!selectedProjectId) return;
    const a = await api.createAgent(selectedProjectId, input);
    setAgents((prev) => [...prev, a]);
  }

  async function handleUpdateAgent(
    agentId: string,
    input: {
      name?: string;
      type?: Agent['type'] | null;
      command?: string;
      argsTemplate?: string[];
      cwd?: string | null;
      systemPrompt?: string | null;
      mcpServers?: McpServerConfig[] | null;
    },
  ) {
    if (!selectedProjectId) return;
    const updated = await api.updateAgent(selectedProjectId, agentId, input);
    setAgents((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
  }

  async function handleDeleteAgent(agentId: string) {
    if (!selectedProjectId) return;
    await api.deleteAgent(selectedProjectId, agentId);
    setAgents((prev) => prev.filter((a) => a.id !== agentId));
  }

  if (authError) {
    return (
      <div className="app">
        <div className="empty">
          <h2>认证失败</h2>
          <p>{authError}</p>
          <p style={{ fontSize: '12px', color: '#888', marginTop: '16px' }}>
            检查 server 是不是在 :4000 跑着
          </p>
        </div>
      </div>
    );
  }

  if (!authReady) {
    return (
      <div className="app">
        <div className="empty">
          <h2>正在连接…</h2>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <Sidebar
        projects={projects}
        selectedId={selectedProjectId}
        onSelect={setSelectedProjectId}
        onCreate={handleCreateProject}
        onDelete={handleDeleteProject}
      />
      <main className="main">
        {selectedProject ? (
          <>
            <Topbar
              project={selectedProject}
              agents={agents}
              streamStatus={streamStatus}
              reconnectAttempt={reconnectAttempt}
              contextUsage={contextUsage}
              goalCount={goals.length}
              runningGoalCount={goals.filter((g) => g.status === 'running').length}
              onManageAgents={() => setShowAgentManager(true)}
              onOpenSettings={() => setShowProjectSettings(true)}
              onOpenGoalPanel={() => setShowGoalPanel(true)}
            />
            <ChatView
              messages={messages}
              contextUsage={contextUsage}
              summaries={summaries}
              onCancel={handleCancel}
              onReply={(id) => {
                const msg = messages.find((m) => m.id === id);
                if (msg) setReplyTo({ id, senderName: msg.senderName, content: msg.content });
              }}
            />
            <Composer agents={agents} projectId={selectedProjectId!} onSend={handleSend} replyTo={replyTo} onClearReply={() => setReplyTo(null)} />
            {showAgentManager && (
              <AgentManager
                project={selectedProject}
                agents={agents}
                presets={presets}
                onAdd={handleAddAgent}
                onUpdate={handleUpdateAgent}
                onRemove={handleDeleteAgent}
                onClose={() => setShowAgentManager(false)}
              />
            )}
            {showProjectSettings && (
              <ProjectSettings
                project={selectedProject}
                onSave={async (input) => {
                  await handleUpdateProject(input);
                  if (selectedProjectId) {
                    const [u, s] = await Promise.all([
                      api.getContextUsage(selectedProjectId),
                      api.listSummaries(selectedProjectId),
                    ]);
                    setContextUsage(u);
                    setSummaries(s);
                  }
                }}
                onClose={() => setShowProjectSettings(false)}
              />
            )}
            {showGoalPanel && (
              <GoalPanel
                project={selectedProject}
                agents={agents}
                onClose={() => setShowGoalPanel(false)}
                onGoalUpdate={(g) => setGoals((prev) => prev.map((x) => (x.id === g.id ? g : x)))}
              />
            )}
          </>
        ) : (
          <div className="empty">
            <h2>选择一个项目开始</h2>
            <p>或在左侧新建一个项目，把本地的 agent 都拉进来。</p>
          </div>
        )}
      </main>
    </div>
  );
}
