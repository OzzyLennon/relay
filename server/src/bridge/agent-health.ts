import { logger } from '../shared/logger.js';

export interface AgentHealthEntry {
  agentId: string;
  agentName: string;
  projectId: string;
  status: 'running' | 'success' | 'error' | 'timeout' | 'idle';
  lastResponseAt: number;
  consecutiveErrors: number;
  totalInvocations: number;
  totalErrors: number;
}

const healthMap = new Map<string, AgentHealthEntry>();

const STALE_THRESHOLD_MS = 60_000;
const MAX_CONSECUTIVE_ERRORS = 3;

export const agentHealth = {
  start(projectId: string, agentId: string, agentName: string): void {
    healthMap.set(agentId, {
      agentId,
      agentName,
      projectId,
      status: 'running',
      lastResponseAt: Date.now(),
      consecutiveErrors: 0,
      totalInvocations: 1,
      totalErrors: 0,
    });
    logger.info('health:agent_started', { agentId, agentName, projectId });
  },

  recordResponse(agentId: string, success: boolean): void {
    const entry = healthMap.get(agentId);
    if (!entry) return;
    entry.status = success ? 'idle' : 'error';
    entry.lastResponseAt = Date.now();
    if (success) {
      entry.consecutiveErrors = 0;
    } else {
      entry.consecutiveErrors++;
      entry.totalErrors++;
    }
  },

  markDone(agentId: string, exitCode: number | null, timedOut: boolean): void {
    const entry = healthMap.get(agentId);
    if (!entry) return;
    if (timedOut) {
      entry.status = 'timeout';
      entry.consecutiveErrors++;
      entry.totalErrors++;
    } else if (exitCode === 0) {
      entry.status = 'idle';
      entry.consecutiveErrors = 0;
    } else {
      entry.status = 'error';
      entry.consecutiveErrors++;
      entry.totalErrors++;
    }
    entry.lastResponseAt = Date.now();
    logger.info('health:agent_done', {
      agentId,
      status: entry.status,
      errors: entry.consecutiveErrors,
    });

    if (entry.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
      logger.warn('health:agent_unhealthy', {
        agentId,
        consecutiveErrors: entry.consecutiveErrors,
      });
    }
  },

  getAll(projectId: string): AgentHealthEntry[] {
    const now = Date.now();
    const result: AgentHealthEntry[] = [];
    for (const entry of healthMap.values()) {
      if (entry.projectId !== projectId) continue;
      if (now - entry.lastResponseAt > STALE_THRESHOLD_MS && entry.status === 'running') {
        entry.status = 'timeout';
      }
      result.push({ ...entry });
    }
    return result;
  },

  isHealthy(agentId: string): boolean {
    const entry = healthMap.get(agentId);
    if (!entry) return true;
    return entry.consecutiveErrors < MAX_CONSECUTIVE_ERRORS;
  },

  clearProject(projectId: string): void {
    for (const [id, entry] of healthMap.entries()) {
      if (entry.projectId === projectId) healthMap.delete(id);
    }
  },
};
