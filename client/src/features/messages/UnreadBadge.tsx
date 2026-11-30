/** "2 new messages" beside a commission in a list (milestone 14). Nothing when all are read. */
import { useUnreadMessages } from '../../api/queries.ts';
import styles from './messages.module.css';

export function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className={styles.badge}>
      {count} new {count === 1 ? 'message' : 'messages'}
    </span>
  );
}

/** The signed-in user's unread counts, as a lookup by commission ID. */
export function useUnreadByCommission(): (commissionId: number) => number {
  const unread = useUnreadMessages();
  const counts = new Map(unread.data?.byCommission.map((c) => [c.commissionId, c.count]));
  return (commissionId) => counts.get(commissionId) ?? 0;
}
