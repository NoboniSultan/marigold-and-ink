/** Messaging (milestone 14): the thread on both commission pages, and the unread badges. */
import { describe, it, expect } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Message } from '@shared/types/message.ts';
import type { Call, MockResponse } from '../../test/utils.tsx';
import { USER, mockApi, page, renderRoute } from '../../test/utils.tsx';

const ADMIN = { ...USER, id: 1, role: 'admin' as const, email: 'owner@example.com' };

const COMMISSION = {
  id: 7,
  clientId: USER.id,
  size: 'A3',
  medium: 'ink',
  subjectCount: 1,
  fulfillmentType: 'digital' as const,
  isRush: false,
  notes: null,
  status: 'in_progress' as const,
  revisionCount: 0,
  revisionLimit: 2,
  quotedTotalCents: 10000,
  depositCents: 5000,
  balanceCents: 5000,
  quoteExpiresAt: null,
  createdAt: '2026-11-24T12:00:00.000Z',
  updatedAt: '2026-11-24T12:00:00.000Z',
  availableTransitions: [],
};

const message = (id: number, from: Message['from'], body: string, mine: boolean): Message => ({
  id,
  commissionId: COMMISSION.id,
  from,
  mine,
  body,
  createdAt: `2026-11-2${id}T15:00:00.000Z`,
  readAt: null,
});

const thread = (messages: Message[], canReply = true): MockResponse => ({
  body: { data: messages, meta: { page: 1, pageSize: 100, total: messages.length, canReply } },
});

/** The client's commission page, with `messages` as its thread. */
function clientPage({
  messages = [] as Message[],
  canReply = true,
  extra = (_call: Call): MockResponse | undefined => undefined,
} = {}) {
  return mockApi((call) => {
    const answer = extra(call);
    if (answer) return answer;
    if (call.path === '/auth/session') return { body: { data: USER } };
    if (call.path === '/commissions/7') return { body: { data: COMMISSION } };
    if (call.path === '/commissions/7/payments') {
      return { body: { data: [], meta: { paymentsEnabled: true, currency: 'usd' } } };
    }
    if (call.path === '/commissions/7/messages' && call.method === 'GET') {
      return thread(messages, canReply);
    }
    if (call.path === '/commissions/7/messages/read') return { status: 204 };
    return undefined;
  });
}

describe('the thread on the client’s commission page', () => {
  it('invites a first message when the thread is empty', async () => {
    clientPage();
    renderRoute('/commissions/7');
    expect(
      await screen.findByText('Have a question about your commission? Send me a message here.'),
    ).toBeInTheDocument();
  });

  it('shows who wrote each message, and marks the studio’s as read', async () => {
    const calls = clientPage({
      messages: [
        message(1, 'client', 'Could the background be blue?', true),
        message(2, 'studio', 'Of course!\nAny particular blue?', false),
      ],
    });
    renderRoute('/commissions/7');

    const list = await screen.findByRole('list', { name: 'Messages in this conversation' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('You');
    expect(items[0]).toHaveTextContent('Could the background be blue?');
    expect(items[1]).toHaveTextContent('Marigold & Ink');
    expect(items[1]).toHaveTextContent('Any particular blue?');

    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'POST' && c.path === '/commissions/7/messages/read'),
      ).toBe(true),
    );
  });

  it('doesn’t mark anything read when nothing new came from the studio', async () => {
    const calls = clientPage({ messages: [message(1, 'client', 'Hello', true)] });
    renderRoute('/commissions/7');
    await screen.findByText('Hello');
    expect(calls.some((c) => c.path === '/commissions/7/messages/read')).toBe(false);
  });

  it('sends a message, then shows the updated thread', async () => {
    const user = userEvent.setup();
    let messages: Message[] = [];
    const calls = clientPage({
      extra: (call) => {
        if (call.path === '/commissions/7/messages' && call.method === 'POST') {
          const sent = message(1, 'client', (call.body as { body: string }).body, true);
          messages = [sent];
          return { status: 201, body: { data: sent } };
        }
        if (call.path === '/commissions/7/messages') return thread(messages);
        return undefined;
      },
    });
    renderRoute('/commissions/7');

    const box = await screen.findByLabelText('Your message');
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();

    await user.type(box, 'Is A3 big enough?');
    await user.click(send);

    expect(await screen.findByText('Is A3 big enough?', { selector: 'p' })).toBeInTheDocument();
    expect(box).toHaveValue('');
    expect(
      calls.find((c) => c.method === 'POST' && c.path === '/commissions/7/messages')?.body,
    ).toEqual({ body: 'Is A3 big enough?' });
  });

  it('shows why a message was refused, and keeps what was written', async () => {
    const user = userEvent.setup();
    clientPage({
      extra: (call) =>
        call.path === '/commissions/7/messages' && call.method === 'POST'
          ? {
              status: 409,
              body: {
                error: {
                  code: 'MESSAGES_CLOSED',
                  message: 'This request is closed, so its messages are read-only',
                },
              },
            }
          : undefined,
    });
    renderRoute('/commissions/7');

    await user.type(await screen.findByLabelText('Your message'), 'Hello');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This request is closed, so its messages are read-only',
    );
    expect(screen.getByLabelText('Your message')).toHaveValue('Hello');
  });

  it('shows a closed request’s thread without a reply box', async () => {
    clientPage({ messages: [message(1, 'studio', 'Sorry to see you go', false)], canReply: false });
    renderRoute('/commissions/7');

    expect(await screen.findByText('Sorry to see you go')).toBeInTheDocument();
    expect(
      screen.getByText('This request is closed, so you can read these messages but not reply.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Your message')).not.toBeInTheDocument();
  });
});

describe('the owner’s side', () => {
  it("signs the client's messages with their name", async () => {
    mockApi((call) => {
      if (call.path === '/auth/session') return { body: { data: ADMIN } };
      if (call.path === '/admin/commissions/7') {
        return {
          body: {
            data: {
              commission: COMMISSION,
              client: { id: USER.id, displayName: 'Ana Client', email: 'ana@example.com' },
              money: {
                paidCents: 0,
                refundedCents: 0,
                withheldForTreesCents: 0,
                refundableCents: 0,
                treeMoneyRefundedCents: 0,
                trees: null,
              },
            },
          },
        };
      }
      if (call.path === '/commissions/7/messages') {
        return thread([
          message(1, 'client', 'Hi!', false),
          message(2, 'studio', 'Hello Ana', true),
        ]);
      }
      return undefined;
    });
    renderRoute('/admin/commissions/7');

    const list = await screen.findByRole('list', { name: 'Messages in this conversation' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Ana Client');
    expect(items[1]).toHaveTextContent('You');
  });

  it('marks commissions with unread messages in the list', async () => {
    mockApi((call) => {
      if (call.path === '/auth/session') return { body: { data: ADMIN } };
      if (call.path === '/admin/commissions') {
        return page([
          { ...COMMISSION, client: null },
          { ...COMMISSION, id: 8, client: null },
        ]);
      }
      if (call.path === '/messages/unread') {
        return { body: { data: { total: 2, byCommission: [{ commissionId: 8, count: 2 }] } } };
      }
      return undefined;
    });
    renderRoute('/admin/commissions');

    const row = (await screen.findByRole('link', { name: '#8' })).closest('tr')!;
    expect(within(row).getByText('2 new messages')).toBeInTheDocument();
    const other = screen.getByRole('link', { name: '#7' }).closest('tr')!;
    expect(within(other).queryByText(/new message/)).not.toBeInTheDocument();
  });
});

describe('the client’s account page', () => {
  it('marks a commission with an unread message', async () => {
    mockApi((call) => {
      if (call.path === '/auth/session') return { body: { data: USER } };
      if (call.path === '/users/me') {
        return { body: { data: { ...USER, hasPassword: true, googleLinked: false } } };
      }
      if (call.path === '/commissions') return page([COMMISSION]);
      if (call.path === '/messages/unread') {
        return { body: { data: { total: 1, byCommission: [{ commissionId: 7, count: 1 }] } } };
      }
      return undefined;
    });
    renderRoute('/account');

    const link = await screen.findByRole('link', { name: 'Request #7' });
    expect(link.closest('li')).toHaveTextContent('1 new message');
  });
});
