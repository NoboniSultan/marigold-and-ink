/**
 * A commission's message thread (milestone 14, ADR 0025), on the client's commission page
 * and the admin's. Plain text; refreshed every 30 seconds while open. Opening it marks the
 * other side's messages as read. A canceled or refunded request's thread is read-only.
 */
import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Message } from '@shared/types/message.ts';
import { fieldErrors, formMessage } from '../../api/client.ts';
import { messagesApi } from '../../api/endpoints.ts';
import { queryKeys, useMessages } from '../../api/queries.ts';
import buttonStyles from '../../components/Button.module.css';
import { ErrorMessage, Loading } from '../../components/Loading.tsx';
import { COPY } from '../../content/copy.ts';
import formStyles from '../../pages/SimplePage.module.css';
import styles from './messages.module.css';

/** Same limit as the server (messages.rules.ts). */
export const MESSAGE_MAX_LENGTH = 5000;

export function formatMessageTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * @param otherName How the other side's messages are signed: "Marigold & Ink" for the
 *   client, the client's name for the owner.
 * @param sectionClassName The page's section style.
 */
export function MessageThread({
  commissionId,
  otherName,
  sectionClassName,
}: {
  commissionId: number;
  otherName: string;
  sectionClassName?: string;
}) {
  const thread = useMessages(commissionId);
  const queryClient = useQueryClient();
  const headingId = useId();

  // Unread messages from the other side become read once they're shown here.
  const unreadIds =
    thread.data?.data
      .filter((m) => !m.mine && m.readAt === null)
      .map((m) => m.id)
      .join(',') ?? '';
  useEffect(() => {
    if (!unreadIds) return;
    messagesApi
      .markRead(commissionId)
      .then(() => queryClient.invalidateQueries({ queryKey: queryKeys.unreadMessages }))
      .catch(() => undefined); // tried again on the next refresh
  }, [commissionId, unreadIds, queryClient]);

  return (
    <section className={sectionClassName} aria-labelledby={headingId}>
      <h2 id={headingId}>{COPY.messages.heading}</h2>
      {thread.isPending ? (
        <Loading label="Loading messages" />
      ) : thread.isError ? (
        <ErrorMessage
          message="The messages couldn't be loaded."
          onRetry={() => void thread.refetch()}
        />
      ) : (
        <>
          <MessageList
            messages={thread.data.data}
            total={thread.data.meta.total}
            otherName={otherName}
          />
          {thread.data.meta.canReply ? (
            <MessageForm commissionId={commissionId} />
          ) : (
            <p className={formStyles.hint}>{COPY.messages.closed}</p>
          )}
        </>
      )}
    </section>
  );
}

function MessageList({
  messages,
  total,
  otherName,
}: {
  messages: Message[];
  total: number;
  otherName: string;
}) {
  if (messages.length === 0) return <p>{COPY.messages.empty}</p>;
  return (
    <>
      {total > messages.length && (
        <p className={formStyles.hint}>Showing the latest {messages.length} messages.</p>
      )}
      <ol className={styles.list} aria-label="Messages in this conversation">
        {messages.map((m) => (
          <li key={m.id} className={`${styles.message} ${m.mine ? styles.mine : ''}`}>
            <p className={styles.meta}>
              <strong>{m.mine ? 'You' : otherName}</strong>{' '}
              <time dateTime={m.createdAt}>{formatMessageTime(m.createdAt)}</time>
            </p>
            <p className={styles.body}>{m.body}</p>
          </li>
        ))}
      </ol>
    </>
  );
}

function MessageForm({ commissionId }: { commissionId: number }) {
  const queryClient = useQueryClient();
  const fieldId = useId();
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (sending || body.trim() === '') return;
    setSending(true);
    setError(null);
    try {
      await messagesApi.send(commissionId, body);
      setBody('');
      await queryClient.invalidateQueries({ queryKey: queryKeys.messages(commissionId) });
    } catch (err) {
      setError(err);
    } finally {
      setSending(false);
    }
  }

  // Ctrl+Enter (or Cmd+Enter) sends; Enter alone starts a new line.
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void send();
  }

  const fieldError = fieldErrors(error).body;
  return (
    <form className={formStyles.form} onSubmit={send} noValidate>
      {error && !fieldError ? (
        <p className={formStyles.formError} role="alert">
          {formMessage(error)}
        </p>
      ) : null}
      <div className={formStyles.field}>
        <label htmlFor={fieldId}>{COPY.messages.label}</label>
        <textarea
          id={fieldId}
          value={body}
          maxLength={MESSAGE_MAX_LENGTH}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={onKeyDown}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? `${fieldId}-error` : undefined}
        />
        {fieldError ? (
          <p id={`${fieldId}-error`} className={formStyles.fieldError} role="alert">
            {fieldError}
          </p>
        ) : null}
      </div>
      <div>
        <button
          type="submit"
          className={`${buttonStyles.button} ${buttonStyles.primary}`}
          disabled={sending || body.trim() === ''}
        >
          {sending ? 'Sending…' : COPY.messages.send}
        </button>
      </div>
    </form>
  );
}
