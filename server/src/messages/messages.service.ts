import { z } from 'zod';
import { NotFoundError, ForbiddenError } from '../shared/errors.js';
import { projectsRepo } from '../projects/projects.repo.js';
import { messagesRepo, type Message } from './messages.repo.js';
import { dispatchMentions } from '../bridge/mention-router.js';
import { logger } from '../shared/logger.js';
import { abortRegistry } from '../bridge/abort-registry.js';
import { projectBus } from '../stream/sse.js';

export const SendMessageSchema = z.object({
  sender: z.string().default('user'),
  senderName: z.string().default('You'),
  content: z.string().min(1).max(20000),
  mentions: z.array(z.string()).default([]),
  parentId: z.string().nullable().optional(),
});

export const messagesService = {
  list(projectId: string, userId?: string) {
    const project = projectsRepo.get(projectId);
    if (!project) throw new NotFoundError('Project', projectId);
    if (userId && project.userId && project.userId !== userId) throw new ForbiddenError();
    return messagesRepo.listByProject(projectId);
  },

  getThread(messageId: string, userId?: string): Message[] {
    const msg = messagesRepo.get(messageId);
    if (!msg) throw new NotFoundError('Message', messageId);
    const project = projectsRepo.get(msg.projectId);
    if (!project) throw new NotFoundError('Project', msg.projectId);
    if (userId && project.userId && project.userId !== userId) throw new ForbiddenError();

    const thread: Message[] = [];
    let current: Message | null = msg;
    while (current) {
      thread.unshift(current);
      current = current.parentId ? messagesRepo.get(current.parentId) : null;
    }
    return thread;
  },

  send(projectId: string, raw: unknown, userId?: string) {
    const project = projectsRepo.get(projectId);
    if (!project) throw new NotFoundError('Project', projectId);
    if (userId && project.userId && project.userId !== userId) throw new ForbiddenError();
    const input = SendMessageSchema.parse(raw);
    const msg = messagesRepo.create({ projectId, ...input });
    projectsRepo.touch(projectId);

    if (input.sender === 'user') {
      dispatchMentions(projectId, msg, userId).catch((err) => {
        logger.error('dispatch:unhandled', {
          projectId,
          message_id: msg.id,
          error: err instanceof Error ? err.message : String(err),
          stack: err instanceof Error ? err.stack : undefined,
        });
      });
    }

    return msg;
  },

  cancel(projectId: string, messageId: string): boolean {
    if (!projectsRepo.get(projectId)) throw new NotFoundError('Project', projectId);
    const msg = messagesRepo.get(messageId);
    if (!msg) throw new NotFoundError('Message', messageId);
    if (msg.status !== 'streaming') return false;
    abortRegistry.cancel(messageId);
    messagesRepo.updateStatus(messageId, 'cancelled');
    messagesRepo.appendChunk(messageId, '\n[cancelled by user]\n');
    projectBus.publish({ type: 'message_cancelled', projectId, messageId });
    logger.info('message:cancelled', { projectId, messageId });
    return true;
  },
};
