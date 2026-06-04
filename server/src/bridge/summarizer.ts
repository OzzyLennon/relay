import { agentsRepo } from '../agents/agents.repo.js';
import { messagesRepo } from '../messages/messages.repo.js';
import { summariesRepo } from '../summaries/summaries.repo.js';
import { projectsRepo } from '../projects/projects.repo.js';
import { projectBus } from '../stream/sse.js';
import { logger } from '../shared/logger.js';
import { estimateTokens } from './context-window.js';
import { buildContextPrompt, runAgent } from './agent-runner.js';

export interface SummarizeOptions {
  projectId: string;
  agentName?: string;
  summaryBudget?: number;
}

const DEFAULT_SUMMARY_BUDGET = 300;

const SUMMARIZE_INSTRUCTION = `你是一个文本压缩专家。请把下面的对话历史压缩成一段简洁的摘要。

要求：
- 保留所有关键信息、决策、结论、待办
- 删除重复、客套话、过渡语
- 输出中文，风格简洁
- 直接输出摘要，不要前缀后缀，不要 markdown

对话历史：
`;

function buildSummarizePrompt(messages: Array<{ senderName: string; content: string }>): string {
  const history = messages
    .map((m) => `[${m.senderName}]: ${m.content}`)
    .join('\n\n');
  return SUMMARIZE_INSTRUCTION + history;
}

export async function checkAndSummarize(opts: SummarizeOptions): Promise<void> {
  const { projectId, agentName, summaryBudget = DEFAULT_SUMMARY_BUDGET } = opts;
  const project = projectsRepo.get(projectId);
  if (!project) return;

  const trigger = project.summarizeTrigger;
  if (trigger <= 0) return;

  const allMsgs = messagesRepo.listByProject(projectId, 2000);
  if (allMsgs.length < 4) return;

  const totalTokens = allMsgs.reduce(
    (sum, m) => sum + estimateTokens(m.senderName) + estimateTokens(m.content) + 4,
    0,
  );
  const usageRatio = totalTokens / project.contextBudget;

  logger.info('summarizer:check', {
    projectId,
    total_messages: allMsgs.length,
    total_tokens: totalTokens,
    budget: project.contextBudget,
    usage_ratio: Math.round(usageRatio * 100) + '%',
    trigger,
  });

  if (usageRatio < trigger) return;

  const latestSummary = summariesRepo.latest(projectId);
  const startIndex = latestSummary ? latestSummary.keptMessages : 0;
  const toCompress = allMsgs.slice(startIndex, -2);
  if (toCompress.length < 2) return;

  const msgsAsText = toCompress.map((m) => ({
    senderName: m.senderName,
    content: m.content,
  }));
  const messageIds = toCompress.map((m) => m.id);

  const agents = agentsRepo.listByProject(projectId);
  let summarizer = agents.find(
    (a) => a.kind === 'claude-code' || a.kind === 'cloud',
  );
  if (agentName) {
    summarizer = agents.find((a) => a.name === agentName) ?? summarizer;
  }
  if (!summarizer) {
    summarizer = agents[0];
  }
  if (!summarizer) {
    logger.warn('summarizer:no_agent', { projectId });
    return;
  }

  logger.info('summarizer:start', {
    projectId,
    agent_id: summarizer.id,
    agent_name: summarizer.name,
    compressing: toCompress.length,
  });

  const summaryText = await runAgent(summarizer, {
    prompt: buildSummarizePrompt(msgsAsText),
    context: '',
    timeoutMs: 30000,
    onChunk: () => {},
  }).then((r) => r.fullOutput.trim());

  const tokenCount = estimateTokens(summaryText);
  const safeTokenCount = tokenCount > 0 ? tokenCount : Math.ceil(summaryText.length * 0.4);

  const summary = summariesRepo.create({
    projectId,
    messageIds,
    summary: summaryText,
    tokenCount: safeTokenCount,
    keptMessages: allMsgs.length,
  });

  logger.info('summarizer:done', {
    projectId,
    summary_id: summary.id,
    token_count: summary.tokenCount,
    compressed_messages: messageIds.length,
    kept_total: summary.keptMessages,
  });

  projectBus.publish({
    type: 'summary_created',
    projectId,
    summaryId: summary.id,
    tokenCount: summary.tokenCount,
    compressedMessages: messageIds.length,
  });
}
