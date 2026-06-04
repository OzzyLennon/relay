import { goalsRepo, type Goal, type Subtask } from './goals.repo.js';
import { agentsRepo } from '../agents/agents.repo.js';
import { projectsRepo } from '../projects/projects.repo.js';
import { sessionManager, type SessionExchange } from '../bridge/session-manager.js';
import { runAgentWithRetry } from '../bridge/agent-runner.js';
import { messagesRepo } from '../messages/messages.repo.js';
import { projectBus } from '../stream/sse.js';
import { logger } from '../shared/logger.js';
import { nanoid } from 'nanoid';

const LOOP_INTERVAL_MS = 2_000;
const SUMMARIZE_EVERY_N_ROUNDS = 3;
const SUMMARIZE_WINDOW = 3;
const MAX_SUMMARY_CHARS = 1000;

const activeTimers = new Map<string, ReturnType<typeof setInterval>>();

export function extractProgressSections(exchanges: SessionExchange[]): string {
  return exchanges
    .map((ex, i) => {
      const m = ex.agentResponse.match(/\[PROGRESS\]([\s\S]*?)\[\/PROGRESS\]/);
      const text = m ? m[1].trim() : ex.agentResponse.slice(0, 200).replace(/\n/g, ' ');
      return `第 ${i + 1} 轮：${text}`;
    })
    .join('\n');
}

export function parseGoalResponse(content: string): { subtasks: Subtask[]; progress: string } {
  const subtasks: Subtask[] = [];
  const subtaskRe = /^\s*[-*]\s*\[([ xX])\]\s*(.+)$/gm;
  let m: RegExpExecArray | null;
  while ((m = subtaskRe.exec(content)) !== null) {
    const done = m[1].toLowerCase() === 'x';
    subtasks.push({
      id: nanoid(6),
      description: m[2].trim(),
      status: done ? 'done' : 'pending',
      completedAt: done ? Date.now() : undefined,
    });
  }

  const progressMatch = content.match(/\[PROGRESS\]([\s\S]*?)\[\/PROGRESS\]/);
  const progress = progressMatch
    ? progressMatch[1].trim()
    : content.split('---')[0].trim().slice(0, 300);

  return { subtasks, progress };
}

function buildGoalPrompt(goal: Goal, agentName: string): string {
  const ctx = sessionManager.buildSessionContext(
    sessionManager.getOrCreate(goal.projectId, goal.agentId, goal.userId ?? undefined).history,
  );

  const subtaskList = goal.subtasks.length > 0
    ? goal.subtasks.map((s) => `  [${s.status === 'done' ? 'x' : ' '}] ${s.description}`).join('\n')
    : '  (还没有子目标)';

  return `你是 "${agentName}"，正在自主完成一个长期目标。

## 目标信息
- 标题: ${goal.title}
- 描述: ${goal.description}
- 当前轮次: ${goal.currentRound} / ${goal.maxRounds}

## 已完成的子目标
${subtaskList}

## 上一轮进度汇报
${goal.progressReport || '(刚开始)'}

## 更早轮次摘要（自动压缩的历史快照）
${goal.rollingSummary || '(暂无)'}

## 最近的会话上下文
${ctx || '(暂无)'}

---

## 你的任务

按以下格式回复：

### [SUBTASKS]
更新子目标列表（用 - [ ] 表示未完成，- [x] 表示已完成）：
- [ ] 子目标描述

### [PROGRESS]
用 2-3 句话描述本轮做了什么，下一步计划做什么。

### [WORK]
（可选）如果本轮做了任何文件改动，在此处描述改了什么。如果只是分析/思考，可以省略。

重要：
1. 每轮只做一个小而具体的任务，不要贪多
2. 完成后更新子目标列表标记 [x]
3. 如果目标已完成，在 SUBTASKS 里全部标记 [x]，并在 PROGRESS 里说明"目标已完成"
4. 达到 ${goal.maxRounds} 轮后自动停止，届时请给出最终总结`;
}

async function runGoalRound(goal: Goal): Promise<void> {
  const agent = agentsRepo.get(goal.agentId);
  if (!agent) {
    goalsRepo.update(goal.id, { status: 'failed' });
    return;
  }

  const project = projectsRepo.get(goal.projectId);
  if (!project) {
    goalsRepo.update(goal.id, { status: 'failed' });
    return;
  }

  goalsRepo.update(goal.id, { currentRound: goal.currentRound + 1 });

  const prompt = buildGoalPrompt(goal, agent.name);

  const placeholder = messagesRepo.create({
    projectId: goal.projectId,
    sender: 'goal',
    senderName: `🎯 ${agent.name}`,
    content: prompt,
    mentions: [],
    parentId: goal.lastMessageId,
    status: 'streaming',
  });

  goalsRepo.update(goal.id, { lastMessageId: placeholder.id });
  projectBus.publish({
    type: 'message_start',
    projectId: goal.projectId,
    messageId: placeholder.id,
    sender: 'goal',
    senderName: `🎯 ${agent.name}`,
  });

  const session = sessionManager.getOrCreate(goal.projectId, goal.agentId, goal.userId ?? undefined);
  const ctx = sessionManager.buildSessionContext(session.history);

  try {
    const result = await runAgentWithRetry(agent, {
      prompt,
      context: ctx,
      timeoutMs: project.timeoutSeconds * 1000,
      maxRetries: project.maxRetries,
      goalContext: {
        goalId: goal.id,
        round: goal.currentRound + 1,
        maxRounds: goal.maxRounds,
      },
    });

    const finalContent = result.output ?? '';
    const { subtasks, progress } = parseGoalResponse(finalContent);

    messagesRepo.updateStatus(placeholder.id, result.timedOut ? 'timeout' : 'done');
    messagesRepo.appendChunk(placeholder.id, finalContent);

    const updatedGoal = goalsRepo.get(goal.id);
    if (!updatedGoal) return;

    let newStatus: Goal['status'] = 'running';
    if (updatedGoal.currentRound >= updatedGoal.maxRounds) {
      newStatus = 'completed';
    }

    const mergedSubtasks = mergeSubtasks(updatedGoal.subtasks, subtasks);
    const report = progress || updatedGoal.progressReport;

    goalsRepo.update(goal.id, {
      status: newStatus,
      subtasks: mergedSubtasks,
      progressReport: report,
    });

    sessionManager.append(session.id, {
      userMessage: prompt,
      agentResponse: finalContent,
      timestamp: Date.now(),
    });
    sessionManager.touch(session.id);

    if (updatedGoal.currentRound % SUMMARIZE_EVERY_N_ROUNDS === 0) {
      const goalExchanges = (sessionManager.get(session.id)?.history ?? [])
        .filter((ex) => ex.timestamp >= goal.createdAt)
        .slice(-SUMMARIZE_WINDOW);
      if (goalExchanges.length > 0) {
        const newSegment = extractProgressSections(goalExchanges);
        const combined = updatedGoal.rollingSummary
          ? `${updatedGoal.rollingSummary}\n\n---\n\n${newSegment}`
          : newSegment;
        const capped = combined.length > MAX_SUMMARY_CHARS
          ? combined.slice(combined.length - MAX_SUMMARY_CHARS)
          : combined;
        goalsRepo.update(updatedGoal.id, { rollingSummary: capped });
        logger.info('goal:rolling_summary_updated', {
          goalId: updatedGoal.id,
          round: updatedGoal.currentRound,
          exchangesUsed: goalExchanges.length,
          summaryChars: capped.length,
        });
      }
    }

    if (result.timedOut) {
      projectBus.publish({ type: 'message_timeout', projectId: goal.projectId, messageId: placeholder.id });
    } else {
      projectBus.publish({ type: 'message_done', projectId: goal.projectId, messageId: placeholder.id, status: 'done' });
    }

    projectBus.publish({
      type: 'goal_progress',
      projectId: goal.projectId,
      goalId: goal.id,
      round: updatedGoal.currentRound,
      maxRounds: updatedGoal.maxRounds,
      progress: report,
      subtasks: mergedSubtasks,
      status: newStatus,
    });

    logger.info('goal:round_done', {
      goalId: goal.id,
      round: updatedGoal.currentRound,
      maxRounds: updatedGoal.maxRounds,
      status: newStatus,
    });

    if ((newStatus as string) === 'completed' || (newStatus as string) === 'failed') {
      stopGoalLoop(goal.id);
    }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    messagesRepo.updateStatus(placeholder.id, 'error');
    messagesRepo.appendChunk(placeholder.id, `\n[Error: ${errorMsg}]`);
    goalsRepo.update(goal.id, {
      progressReport: `${goal.progressReport}\n[Error: ${errorMsg}]`.trim(),
    });
    projectBus.publish({
      type: 'message_error',
      projectId: goal.projectId,
      messageId: placeholder.id,
    });
    logger.error('goal:round_error', { goalId: goal.id, error: errorMsg });
  }
}

function mergeSubtasks(existing: Subtask[], incoming: Subtask[]): Subtask[] {
  const map = new Map<string, Subtask>();
  for (const s of existing) map.set(s.description, s);
  for (const s of incoming) {
    const existing = map.get(s.description);
    if (existing) {
      if (s.status === 'done' && existing.status !== 'done') {
        existing.status = 'done';
        existing.completedAt = s.completedAt ?? Date.now();
      }
    } else {
      map.set(s.description, s);
    }
  }
  return Array.from(map.values());
}

function stopGoalLoop(goalId: string): void {
  const timer = activeTimers.get(goalId);
  if (timer) {
    clearInterval(timer);
    activeTimers.delete(goalId);
  }
}

export function startGoalLoop(goal: Goal): void {
  if (activeTimers.has(goal.id)) return;

  const intervalId = setInterval(async () => {
    const current = goalsRepo.get(goal.id);
    if (!current) {
      stopGoalLoop(goal.id);
      return;
    }
    if (current.status !== 'running') {
      stopGoalLoop(goal.id);
      return;
    }
    await runGoalRound(current);
  }, LOOP_INTERVAL_MS);

  activeTimers.set(goal.id, intervalId);
  logger.info('goal:loop_started', { goalId: goal.id });
}

export function stopGoalLoopFn(goalId: string): void {
  stopGoalLoop(goalId);
  const updated = goalsRepo.update(goalId, { status: 'paused' });
  if (updated) {
    projectBus.publish({
      type: 'goal_status_changed',
      projectId: updated.projectId,
      goalId,
      status: 'paused',
    });
  }
  logger.info('goal:loop_stopped', { goalId });
}

export function resumeGoalLoop(goal: Goal): void {
  if (activeTimers.has(goal.id)) return;
  startGoalLoop(goal);
  projectBus.publish({
    type: 'goal_status_changed',
    projectId: goal.projectId,
    goalId: goal.id,
    status: 'running',
  });
  logger.info('goal:loop_resumed', { goalId: goal.id });
}

export function initGoalLoops(): void {
  const active = goalsRepo.listActive();
  for (const goal of active) {
    logger.info('goal:resume_on_startup', { goalId: goal.id });
    startGoalLoop(goal);
  }
}
