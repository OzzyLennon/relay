// 全局取消信号注册表：messageId → AbortController
// 允许从 HTTP cancel 端点中断正在运行的 agent

const registry = new Map<string, AbortController>();

export const abortRegistry = {
  register(messageId: string): AbortController {
    const ac = new AbortController();
    registry.set(messageId, ac);
    return ac;
  },

  cancel(messageId: string): boolean {
    const ac = registry.get(messageId);
    if (!ac) return false;
    ac.abort();
    registry.delete(messageId);
    return true;
  },

  get(messageId: string): AbortController | undefined {
    return registry.get(messageId);
  },

  isRegistered(messageId: string): boolean {
    return registry.has(messageId);
  },

  unregister(messageId: string): void {
    registry.delete(messageId);
  },

  clear(): void {
    for (const ac of registry.values()) {
      ac.abort();
    }
    registry.clear();
  },
};
