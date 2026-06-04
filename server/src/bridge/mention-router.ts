import { agentsRepo } from '../agents/agents.repo.js';
import { messagesRepo } from '../messages/messages.repo.js';
import { summariesRepo } from '../summaries/summaries.repo.js';
import { projectsRepo } from '../projects/projects.repo.js';
import { buildContextPrompt, runAgentWithRetry, type RunResult } from './agent-runner.js';
import { agentHealth } from './agent-health.js';
import { sessionManager } from './session-manager.js';
import { projectBus } from '../stream/sse.js';
import { logger } from '../shared/logger.js';
import { abortRegistry } from './abort-registry.js';
import type { McpServerConfig } from './mcp-client.js';
import { buildBoundedContext } from './context-window.js';
import { checkAndSummarize } from './summarizer.js';
import { collectProjectMetadata, buildProjectContextBlock } from './project-metadata.js';

const MENTION_RE = /@([\w-]+)/g;

export function parseMentions(content: string, agents: ReturnType<typeof agentsRepo.listByProject>): string[] {
  const names = new Set<string>();
  let m: RegExpExecArray | null;
  MENTION_RE.lastIndex = 0;
  while ((m = MENTION_RE.exec(content)) !== null) {
    names.add(m[1]);
  }
  const byName = new Map(agents.map((a) => [a.name.toLowerCase(), a.id]));
  const result: string[] = [];
  for (const n of names) {
    const id = byName.get(n.toLowerCase());
    if (id) result.push(id);
  }
  return result;
}

export function mentionsAgent(
  content: string,
  agents: ReturnType<typeof agentsRepo.listByProject>,
) {
  const ids = new Set(parseMentions(content, agents));
  return agents.filter((a) => ids.has(a.id));
}

interface DispatchContext {
  messageId: string;
  projectId: string;
  agentId: string;
  agentName: string;
  maxRetries: number;
  mcpServers?: McpServerConfig[];
}

function buildDispatchHooks(ctx: DispatchContext) {
  return {
    isCancelled: () => messagesRepo.get(ctx.messageId)?.status === 'cancelled',
    acquireAbort: () => {
      const ac = abortRegistry.register(ctx.messageId);
      return { signal: ac.signal, release: () => abortRegistry.unregister(ctx.messageId) };
    },
    onChunk: (chunk: string) => {
      messagesRepo.appendChunk(ctx.messageId, chunk);
      projectBus.publish({ type: 'message_chunk', projectId: ctx.projectId, messageId: ctx.messageId, chunk });
    },
    onStderr: (chunk: string) => {
      logger.warn('agent:stderr', { agent_id: ctx.agentId, messageId: ctx.messageId, chunk });
    },
    onRetryStart: ({ failedAttempt }: { failedAttempt: number; nextAttempt: number; result: RunResult }) => {
      messagesRepo.incrementRetry(ctx.messageId);
      messagesRepo.resetContent(ctx.messageId);
      messagesRepo.updateStatus(ctx.messageId, 'streaming');
      projectBus.publish({ type: 'message_start', projectId: ctx.projectId, messageId: ctx.messageId, sender: ctx.agentId, senderName: ctx.agentName });
      logger.info('dispatch:retry', { messageId: ctx.messageId, agent_id: ctx.agentId, retry: failedAttempt });
    },
    onComplete: async (result: RunResult, totalAttempts: number) => {
      if (result.cancelled || result.aborted) {
        messagesRepo.updateStatus(ctx.messageId, 'cancelled');
        messagesRepo.appendChunk(ctx.messageId, '\n[cancelled by user]\n');
        projectBus.publish({ type: 'message_cancelled', projectId: ctx.projectId, messageId: ctx.messageId });
        return;
      }
      const failed = result.exitCode !== 0 && result.exitCode !== null;
      if (!failed && !result.timedOut) {
        messagesRepo.updateStatus(ctx.messageId, 'done');
        projectBus.publish({ type: 'message_done', projectId: ctx.projectId, messageId: ctx.messageId, status: 'done' });
        return;
      }
      messagesRepo.incrementRetry(ctx.messageId);
      const status: 'timeout' | 'error' = result.timedOut ? 'timeout' : 'error';
      const prefix = result.timedOut ? '[timeout]' : '[error]';
      if (result.timedOut || (result.exitCode !== null && result.exitCode !== 0)) {
        messagesRepo.appendChunk(
          ctx.messageId,
          `\n${prefix} max retries (${ctx.maxRetries}) reached, last exit code: ${result.exitCode}\n`,
        );
      } else {
        const errMsg = 'agent run threw an exception';
        messagesRepo.appendChunk(ctx.messageId, `\n[error] ${errMsg}\n`);
      }
      messagesRepo.updateStatus(ctx.messageId, status);
      projectBus.publish({ type: 'message_done', projectId: ctx.projectId, messageId: ctx.messageId, status });
      logger.warn('agent:final_fail', { messageId: ctx.messageId, agent_id: ctx.agentId, totalAttempts, status });
    },
  };
}

export async function dispatchMentions(
  projectId: string,
  userMessage: ReturnType<typeof messagesRepo.get>,
  userId?: string,
): Promise<void> {
  if (!userMessage) return;

  const project = projectsRepo.get(projectId);
  if (!project) {
    logger.warn('dispatch:project_missing', { projectId });
    return;
  }
  const agents = agentsRepo.listByProject(projectId);
  if (agents.length === 0) {
    logger.info('dispatch:no_agents', { projectId });
    return;
  }

  const targets = mentionsAgent(userMessage.content, agents);
  if (targets.length === 0) {
    logger.info('dispatch:no_mentions', { projectId, message_id: userMessage.id });
    return;
  }
  logger.info('dispatch:will_run', {
    projectId,
    message_id: userMessage.id,
    target_count: targets.length,
    target_names: targets.map((a) => a.name),
    timeout_seconds: project.timeoutSeconds,
    max_retries: project.maxRetries,
  });

  const allMessages = messagesRepo.listByProject(projectId, 500);
  const latestSummary = summariesRepo.latest(projectId);
  const summaryInput = latestSummary
    ? { summary: latestSummary.summary, messageIds: latestSummary.messageIds, tokenCount: latestSummary.tokenCount, keptMessages: latestSummary.keptMessages, createdAt: latestSummary.createdAt }
    : null;
  const ctx = buildBoundedContext(
    allMessages.map((m) => ({ senderName: m.senderName, content: m.content, createdAt: m.createdAt })),
    project.contextBudget,
    project.maxContextMessages,
    summaryInput,
  );

  for (const agent of targets) {
    const userStillExists = messagesRepo.get(userMessage.id);
    if (!userStillExists) {
      logger.info('dispatch:user_msg_gone', { userMessageId: userMessage.id, agent: agent.name });
      continue;
    }
    const alreadyDispatched = messagesRepo.listByProject(projectId).find(
      (m) => m.parentId === userMessage.id && m.sender === agent.id,
    );
    if (alreadyDispatched) {
      logger.info('dispatch:already_dispatched', { userMessageId: userMessage.id, agent: agent.name, placeholderId: alreadyDispatched.id });
      continue;
    }
    const placeholder = messagesRepo.create({
      projectId, sender: agent.id, senderName: agent.name,
      content: '', mentions: [agent.id], status: 'streaming', parentId: userMessage.id,
    });
    projectBus.publish({ type: 'message_start', projectId, messageId: placeholder.id, sender: agent.id, senderName: agent.name });

    let prompt = buildContextPrompt(project.name, ctx.history, userMessage.content, agent.systemPrompt);

    const session = sessionManager.getOrCreate(projectId, agent.id, userId);
    const sessionContext = sessionManager.buildSessionContext(session.history);
    if (sessionContext) {
      prompt = sessionContext + '\n' + prompt;
      logger.info('session:context-injected', { sessionId: session.id, exchanges: session.history.length });
    }

    if (agent.type === 'coding' && agent.cwd && project.enableProjectContext) {
      const meta = await collectProjectMetadata(agent.cwd).catch((err) => {
        logger.warn('project-metadata:failed', { cwd: agent.cwd, error: String(err) });
        return null;
      });
      if (meta) {
        const contextBlock = buildProjectContextBlock(meta);
        prompt = contextBlock + '\n\n' + prompt;
        logger.info('project-metadata:injected', { cwd: agent.cwd, files: meta.gitDiffFiles.length, branch: meta.gitBranch });
      }
    }

    const result = await runAgentWithRetry(agent, {
      prompt,
      context: ctx.history.join('\n\n'),
      timeoutMs: project.timeoutSeconds * 1000,
      maxRetries: project.maxRetries,
      mcpServers: agent.mcpServers,
      hooks: buildDispatchHooks({
        messageId: placeholder.id,
        projectId,
        agentId: agent.id,
        agentName: agent.name,
        maxRetries: project.maxRetries,
        mcpServers: agent.mcpServers,
      }),
    });

    agentHealth.recordResponse(agent.id, !result.timedOut);

    if (!result.cancelled) {
      sessionManager.append(session.id, {
        userMessage: userMessage.content,
        agentResponse: result.fullOutput,
        timestamp: Date.now(),
      });
      logger.info('session:exchange-appended', { sessionId: session.id, outputLen: result.fullOutput.length });
    }
  }

  checkAndSummarize({ projectId }).catch((err) => {
    logger.error('summarizer:unhandled', { projectId, error: String(err) });
  });
}
