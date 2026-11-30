import type { Request, Response } from 'express';
import type { ApiResponse } from '@shared/types/api.ts';
import type { Message, MessagesResponse, UnreadMessages } from '@shared/types/message.ts';
import { sendQueuedEmails } from '../../lib/sendQueuedEmails.ts';
import * as messagesService from './messages.service.ts';

type User = { id: number; role: 'client' | 'admin' };

const commissionId = (req: Request) => (req.validated.params as { id: number }).id;

export async function list(req: Request, res: Response) {
  const { messages, meta } = await messagesService.listMessages(
    req.user as User,
    commissionId(req),
    req.validated.query as { page: number; pageSize: number },
  );
  res.json({ data: messages, meta } satisfies MessagesResponse);
}

export async function create(req: Request, res: Response) {
  const { body } = req.validated.body as { body: string };
  const message = await messagesService.postMessage(req.user as User, commissionId(req), body);
  await sendQueuedEmails(req);
  res.status(201).json({ data: message } satisfies ApiResponse<Message>);
}

export async function markRead(req: Request, res: Response) {
  await messagesService.markRead(req.user as User, commissionId(req));
  res.status(204).end();
}

export async function unread(req: Request, res: Response) {
  const unread = await messagesService.unreadMessages(req.user as User);
  res.json({ data: unread } satisfies ApiResponse<UnreadMessages>);
}
