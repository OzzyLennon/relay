// context-window.ts 纯函数单测 v2
import { buildBoundedContext, estimateTokens } from '../dist/bridge/context-window.js';

function eq(a, b, label) {
  const aStr = JSON.stringify(a);
  const bStr = JSON.stringify(b);
  if (aStr !== bStr) {
    console.error(`  ✗ ${label}: expected ${bStr}, got ${aStr}`);
    process.exit(1);
  }
  console.log(`  ✓ ${label}`);
}

{
  console.log('=== estimateTokens ===');
  eq(estimateTokens(''), 0, '空串 = 0');
  eq(estimateTokens('hello'), 2, '5 英文字符 = 2 tokens');
  eq(estimateTokens('中文'), 2, '2 个中文 = 2 tokens');
  eq(estimateTokens('a中b'), 2, 'a(0.25) + 中(1) + b(0.25) = 1.5 → ceil = 2');
}

{
  console.log('\n=== buildBoundedContext — empty input ===');
  const r = buildBoundedContext([], 1000, 30, null);
  eq(r.kept, 0, 'kept=0');
  eq(r.omitted, 0, 'omitted=0');
  eq(r.usedTokens, 0, 'usedTokens=0');
  eq(r.truncated, false, 'not truncated');
  eq(r.fromSummary, false, 'fromSummary=false');
  eq(r.history, [], 'empty history');
}

{
  console.log('\n=== buildBoundedContext — fits, no summary ===');
  const msgs = [
    { senderName: 'u', content: 'hi', createdAt: 1 },
    { senderName: 'a', content: 'hello', createdAt: 2 },
  ];
  const r = buildBoundedContext(msgs, 1000, 30, null);
  eq(r.kept, 2, 'kept=2');
  eq(r.omitted, 0, 'omitted=0');
  eq(r.truncated, false, 'not truncated');
  eq(r.fromSummary, false, 'fromSummary=false');
  eq(r.history.length, 2, 'history=2 lines');
}

{
  console.log('\n=== buildBoundedContext — capped by maxMessages, no summary ===');
  const msgs = Array.from({ length: 10 }, (_, i) => ({
    senderName: 'u', content: 'msg-' + i, createdAt: i,
  }));
  const r = buildBoundedContext(msgs, 100000, 3, null);
  eq(r.kept, 3, 'kept=3 (capped by max)');
  eq(r.omitted, 7, 'omitted=7');
  eq(r.truncated, true, 'truncated');
  eq(r.fromSummary, false, 'fromSummary=false');
  eq(r.history[0], '[Earlier 7 messages omitted for context length]', 'marker at [0]');
  eq(r.history[1], '[u]: msg-7', 'first kept at [1]');
}

{
  console.log('\n=== buildBoundedContext — with summary ===');
  const msgs = [
    { senderName: 'u', content: 'old message 1', createdAt: 1 },
    { senderName: 'u', content: 'old message 2', createdAt: 2 },
    { senderName: 'u', content: 'recent message', createdAt: 3 },
  ];
  const summary = {
    summary: 'Earlier对话摘要：用户问了两个问题，agent都回答了。',
    messageIds: ['id1', 'id2'],
    tokenCount: 30,
    keptMessages: 2,
    createdAt: 1000,
  };
  const r = buildBoundedContext(msgs, 128, 10, summary);
  eq(r.fromSummary, true, 'fromSummary=true');
  eq(r.kept >= 1, true, 'kept >= 1 (recent message)');
  eq(r.history[0].includes('以下是早期对话的摘要'), true, 'history[0] is summary line');
  eq(r.history[0].includes('2 条消息'), true, 'summary line mentions compressed count');
  eq(r.history[0].includes('Earlier对话摘要'), true, 'summary content is in first line');
}

{
  console.log('\n=== buildBoundedContext — with summary, all old dropped ===');
  const msgs = Array.from({ length: 50 }, (_, i) => ({
    senderName: 'u', content: 'msg-' + i, createdAt: i,
  }));
  const summary = {
    summary: '对话摘要：讨论了很多话题。',
    messageIds: Array.from({ length: 40 }, (_, i) => 'id' + i),
    tokenCount: 15,
    keptMessages: 40,
    createdAt: 1000,
  };
  const r = buildBoundedContext(msgs, 128, 10, summary);
  eq(r.fromSummary, true, 'fromSummary=true');
  eq(r.history[0].includes('以下是早期对话的摘要'), true, 'summary prefix present');
  eq(r.omitted > 0, true, 'omitted > 0 (many old messages)');
}

console.log('\n✅ 所有纯函数单测通过（含摘要路径）');
