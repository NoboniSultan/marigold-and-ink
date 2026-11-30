/**
 * A commission's message thread (milestone 14, ADR 0025): the client and the studio write
 * plain-text messages; the other side is emailed about a new one unless it already had an
 * unread message in the thread. A canceled or refunded request's thread is read-only.
 */
import type { PoolClient } from 'pg';
import type { Message, UnreadMessages } from '@shared/types/message.ts';
import { config } from '../../config/env.js';
import { withTransaction } from '../../db/transaction.ts';
import { ConflictError } from '../../errors/index.js';
import { toLimitOffset, toPageMeta } from '../../lib/pagination.js';
import * as commissionsService from '../commissions/commissions.service.js';
import * as notificationsService from '../notifications/notifications.service.ts';
import * as usersService from '../users/users.service.ts';
import { clientMessageEmail, ownerMessageEmail } from './messages.emails.ts';
import * as messagesRepository from './messages.repository.ts';
import type { MessageRecord, Side } from './messages.repository.ts';
import { canReply, shouldEmail, sideOf } from './messages.rules.ts';

interface SessionUser {
  id: number;
  role: 'client' | 'admin';
}

const other = (side: Side): Side => (side === 'client' ? 'studio' : 'client');
const siteUrl = () => config.publicUrl ?? '';

function toApi(message: MessageRecord, viewer: SessionUser): Message {
  return {
    id: message.id,
    commissionId: message.commissionId,
    from: message.from,
    mine: message.from === sideOf(viewer),
    body: message.body,
    createdAt: message.createdAt.toISOString(),
    readAt: message.readAt?.toISOString() ?? null,
  };
}

/** The newest page of the thread (oldest first), and whether the viewer can reply. */
export async function listMessages(
  user: SessionUser,
  commissionId: number,
  pagination: { page: number; pageSize: number },
) {
  const commission = await commissionsService.getCommissionForUser(commissionId, user);
  const { messages, total } = await messagesRepository.listForCommission(
    commissionId,
    toLimitOffset(pagination),
  );
  return {
    messages: messages.map((m) => toApi(m, user)),
    meta: { ...toPageMeta(pagination, total), canReply: canReply(commission.status) },
  };
}

/**
 * Posts a message. Under the commission's lock, so the status is current and two messages at
 * once can't both decide to email. Replying also marks the other side's messages as read.
 */
export async function postMessage(
  user: SessionUser,
  commissionId: number,
  body: string,
): Promise<Message> {
  await commissionsService.getCommissionForUser(commissionId, user); // 404 / 403 first
  return withTransaction(async (tx) => {
    const commission = await commissionsService.lockCommission(commissionId, tx);
    if (!canReply(commission.status)) {
      throw new ConflictError('This request is closed, so its messages are read-only', {
        code: 'MESSAGES_CLOSED',
      });
    }
    const from = sideOf(user);
    const unreadBefore = await messagesRepository.countUnreadFrom(commissionId, from, tx);
    const message = await messagesRepository.insert(
      { commissionId, senderUserId: user.id, body },
      tx,
    );
    await messagesRepository.markReadFrom(commissionId, other(from), tx);
    if (shouldEmail(unreadBefore)) await queueNewMessageEmail(commission, from, tx);
    return toApi(message, user);
  });
}

/** The viewer opened the thread: the other side's messages are now read. */
export async function markRead(user: SessionUser, commissionId: number): Promise<void> {
  await commissionsService.getCommissionForUser(commissionId, user);
  await messagesRepository.markReadFrom(commissionId, other(sideOf(user)));
}

/** The viewer's unread messages: a client's on their commissions, the studio's on all. */
export async function unreadMessages(user: SessionUser): Promise<UnreadMessages> {
  const byCommission = await messagesRepository.unreadByCommission({
    from: other(sideOf(user)),
    clientId: user.role === 'admin' ? null : user.id,
  });
  return { total: byCommission.reduce((sum, c) => sum + c.count, 0), byCommission };
}

/** The whole thread, for the client's data download (GET /users/me/export). */
export async function threadForExport(commissionId: number) {
  const { messages } = await messagesRepository.listForCommission(commissionId, {
    limit: null,
    offset: 0,
  });
  return messages.map((m) => ({
    from: m.from,
    body: m.body,
    createdAt: m.createdAt.toISOString(),
  }));
}

/**
 * Account deletion (inside its transaction): the threads on the client's commissions go,
 * both sides, like the commission notes and reference photos.
 */
export function deleteForDeletedClient(clientId: number, { client }: { client: PoolClient }) {
  return messagesRepository.deleteForClient(clientId, client);
}

async function queueNewMessageEmail(
  commission: { id: number; clientId: number },
  from: Side,
  tx: PoolClient,
): Promise<void> {
  const client = await usersService.findById(commission.clientId, { client: tx });
  if (from === 'studio') {
    if (!client) return; // the account was deleted
    await notificationsService.queueEmail(
      'message.to_client',
      clientMessageEmail(client.email, `${siteUrl()}/commissions/${commission.id}`),
      { userId: client.id, client: tx },
    );
    return;
  }
  const facts = {
    commissionId: commission.id,
    clientName: client?.displayName ?? 'A deleted account',
    adminUrl: `${siteUrl()}/admin/commissions/${commission.id}`,
  };
  for (const admin of await usersService.findAdmins({ client: tx })) {
    await notificationsService.queueEmail(
      'message.to_owner',
      ownerMessageEmail(admin.email, facts),
      {
        userId: admin.id,
        client: tx,
      },
    );
  }
}
