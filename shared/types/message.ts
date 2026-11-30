/** A message in a commission's thread (milestone 14, ADR 0025). */
export interface Message {
  id: number;
  commissionId: number;
  /** Who wrote it: the commission's client, or the studio (the owner). */
  from: 'client' | 'studio';
  /** True when the viewer's side wrote it (the client's own, or the studio's for the owner). */
  mine: boolean;
  body: string;
  createdAt: string;
  /** When the other side read it, or null while unread. */
  readAt: string | null;
}

/** GET /commissions/:id/messages: the newest page, oldest first, and whether replies are open. */
export interface MessagesResponse {
  data: Message[];
  meta: { page: number; pageSize: number; total: number; canReply: boolean };
}

export interface NewMessage {
  body: string;
}

/** GET /messages/unread: the viewer's unread messages, per commission. */
export interface UnreadMessages {
  total: number;
  byCommission: { commissionId: number; count: number }[];
}
