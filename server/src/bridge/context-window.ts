// 上下文窗口管理 v2：支持摘要压缩

export const DEFAULT_CONTEXT_BUDGET = 16000;
export const DEFAULT_MAX_MESSAGES = 30;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  let tokens = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x3400 && code <= 0x4dbf) tokens += 1;
    else if (code >= 0x4e00 && code <= 0x9fff) tokens += 1;
    else if (code >= 0xf900 && code <= 0xfaff) tokens += 1;
    else tokens += 0.25;
  }
  return Math.ceil(tokens);
}

export function estimateMessageTokens(senderName: string, content: string): number {
  return estimateTokens(senderName) + estimateTokens(content) + 4;
}

export interface BoundedContext {
  history: string[];
  omitted: number;
  kept: number;
  usedTokens: number;
  budget: number;
  truncated: boolean;
  fromSummary: boolean;
}

export interface ContextInput {
  senderName: string;
  content: string;
  createdAt: number;
}

export interface SummaryInput {
  summary: string;
  messageIds: string[];
  tokenCount: number;
  keptMessages: number;
  createdAt: number;
}

function fitMessages(
  messages: ContextInput[],
  budget: number,
): { kept: ContextInput[]; omitted: number; usedTokens: number } {
  const reversed = [...messages].reverse();
  const kept: ContextInput[] = [];
  let usedTokens = 0;

  for (const msg of reversed) {
    if (usedTokens === 0) {
      const t = estimateMessageTokens(msg.senderName, msg.content);
      usedTokens += t;
      kept.unshift(msg);
    } else {
      const t = estimateMessageTokens(msg.senderName, msg.content);
      if (usedTokens + t <= budget) {
        usedTokens += t;
        kept.unshift(msg);
      }
    }
  }

  return {
    kept,
    omitted: messages.length - kept.length,
    usedTokens,
  };
}

export function buildBoundedContext(
  messages: ContextInput[],
  budget: number,
  maxMessages: number,
  summary: SummaryInput | null,
): BoundedContext {
  const safeBudget = Math.max(128, budget);
  const safeMax = Math.max(1, maxMessages);

  if (messages.length === 0) {
    return {
      history: [],
      omitted: 0,
      kept: 0,
      usedTokens: 0,
      budget: safeBudget,
      truncated: false,
      fromSummary: false,
    };
  }

  if (summary) {
    const summaryLine = `[以下是早期对话的摘要（共压缩了 ${summary.messageIds.length} 条消息）：]\n${summary.summary}`;
    const summaryTokens = estimateTokens(summaryLine);
    const budgetAfterSummary = safeBudget - summaryTokens - 6;

    const recentMessages = messages.slice(-safeMax);
    const { kept, omitted: msgOmitted } = fitMessages(recentMessages, budgetAfterSummary);

    const actualOmitted =
      summary.keptMessages +
      msgOmitted;

    const history: string[] = [summaryLine];
    for (const m of kept) {
      history.push(`[${m.senderName}]: ${m.content}`);
    }

    return {
      history,
      omitted: actualOmitted,
      kept: kept.length,
      usedTokens: summaryTokens + kept.reduce(
        (s, m) => s + estimateMessageTokens(m.senderName, m.content),
        0,
      ),
      budget: safeBudget,
      truncated: actualOmitted > 0,
      fromSummary: true,
    };
  }

  const reversed = [...messages].reverse();
  const kept: ContextInput[] = [];
  let usedTokens = 0;

  for (const msg of reversed) {
    if (kept.length >= safeMax) break;
    const tokens = estimateMessageTokens(msg.senderName, msg.content);
    if (usedTokens + tokens > safeBudget) continue;
    usedTokens += tokens;
    kept.unshift(msg);
  }

  const omitted = messages.length - kept.length;
  const history: string[] = [];
  if (omitted > 0) {
    history.push(`[Earlier ${omitted} messages omitted for context length]`);
  }
  for (const m of kept) {
    history.push(`[${m.senderName}]: ${m.content}`);
  }

  return {
    history,
    omitted,
    kept: kept.length,
    usedTokens,
    budget: safeBudget,
    truncated: omitted > 0,
    fromSummary: false,
  };
}
