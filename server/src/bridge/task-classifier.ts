export type AgentType = 'coding' | 'general';

export interface ClassificationResult {
  type: AgentType | null;
  reason: string;
  recommendedAgents: Array<{ name: string; type: AgentType }>;
}

const CODING_PATTERNS = [
  /\b(读|读取|读取文件|打开|查看|改|修改|改动|编辑|新增|删除|创建|新建)\s*[\/\.\\]?\S+/,
  /\.(ts|tsx|js|jsx|py|go|rs|java|cpp|c|h|hpp|css|scss|html|json|yaml|yml|toml|md|sh|bash|zsh|ps1|sql|xml)\b/i,
  /\b(文件|源码|源代码|code|代码|函数|类|接口|模块|变量|常量|类型)\b/,
  /\b(git|github|commit|push|pull|branch|merge|checkout|rebase|diff|stash)\b/i,
  /\b(import|export|from|require|module|package)\b/,
  /\b(跑|运行|执行|启动|build|compile|编译|打包|部署|deploy)\b/i,
  /\b(npm|yarn|pnpm|bun|pip|cargo|go\s+mod|gradle|maven|make|cmake)\b/i,
  /\b(test|tests|测试|单元测试|集成测试|测试用例|spec|jest|vitest|pytest)\b/i,
  /\b(lint|fmt|format|eslint|prettier|ruff|black|rustfmt)\b/i,
  /\b(debug|调试|断点|inspect|profiler|performance)\b/i,
  /\b(接口|API|rest|graphql|endpoint|路由|route|middleware|apis?)\b/i,
  /\b(数据库|db|database|sql|query|schema|migration)\b/i,
  /\b(重构|refactor|重写|优化|性能|可读性)\b/i,
  /\b(bug|fix|修复|issue|缺陷|错误)\b/i,
  /\b(config|配置|env|环境变量|.env|.gitignore)\b/i,
  /\b(代码审查|review|pr|pull.request|code review)\b/i,
];

const GENERAL_PATTERNS = [
  /\b(翻译|translate|译成|译为|中英互译)\b/,
  /\b(总结|summarize|概括|摘要|凝练)\b/,
  /\b(写邮件|写封信|发邮件|email|draft|起草)\b/,
  /\b(写文章|写作文|写报告|写文档|写笔记)\b/,
  /\b(解释|explain|说明|讲讲|讲一下)\b/,
  /\b(查|搜索|search|google|百度|bing)\s+\S+/i,
  /\b(做计划|plan|规划|安排|日程)\b/i,
  /\b(计算|算|calc|compute|统计)\b/,
  /\b(润色|改写|优化文字|优化语言|polish|rewriting)\b/,
  /\b(翻译成英文|翻译成中文|翻译成日语)\b/,
  /\b(生成|create|make)\s+\S+\s+(文本|文案|内容|文章)\b/i,
];

function countCodingSignals(text: string): number {
  let count = 0;
  for (const pattern of CODING_PATTERNS) {
    if (pattern.test(text)) count++;
  }
  return count;
}

function countGeneralSignals(text: string): number {
  let count = 0;
  for (const pattern of GENERAL_PATTERNS) {
    if (pattern.test(text)) count++;
  }
  return count;
}

export function classifyTask(content: string): { type: AgentType | null; reason: string } {
  if (!content || !content.trim()) {
    return { type: null, reason: 'empty message' };
  }

  const text = content.trim();

  const codingScore = countCodingSignals(text);
  const generalScore = countGeneralSignals(text);

  if (codingScore > generalScore && codingScore >= 1) {
    return {
      type: 'coding',
      reason: codingScore >= 3
        ? 'strong coding signals detected'
        : 'likely coding task',
    };
  }

  if (generalScore > codingScore && generalScore >= 1) {
    return {
      type: 'general',
      reason: generalScore >= 2
        ? 'strong general task signals detected'
        : 'likely general task',
    };
  }

  return { type: null, reason: 'ambiguous or no strong signals' };
}

export function recommendAgents(
  content: string,
  agents: Array<{ name: string; type: AgentType }>,
): Array<{ name: string; type: AgentType }> {
  const { type } = classifyTask(content);
  if (!type) return [];
  return agents.filter((a) => a.type === type);
}
