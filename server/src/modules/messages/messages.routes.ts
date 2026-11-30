import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { messageRateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import * as messagesController from './messages.controller.ts';
import { commissionParams, listMessagesQuery, newMessageBody } from './messages.validation.ts';

/**
 * Mounted at /commissions/:id/messages: the commission's own client, or the admin (the
 * service checks which).
 */
export const commissionMessagesRouter = Router({ mergeParams: true });
commissionMessagesRouter.use(requireAuth);

commissionMessagesRouter.get(
  '/',
  validate({ params: commissionParams, query: listMessagesQuery }),
  messagesController.list,
);
commissionMessagesRouter.post(
  '/',
  messageRateLimiter,
  validate({ params: commissionParams, body: newMessageBody }),
  messagesController.create,
);
commissionMessagesRouter.post(
  '/read',
  validate({ params: commissionParams }),
  messagesController.markRead,
);

/** Mounted at /messages: the signed-in user's unread counts. */
export const messagesRouter = Router();
messagesRouter.use(requireAuth);

messagesRouter.get('/unread', messagesController.unread);
