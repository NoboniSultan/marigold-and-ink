import { useShopStatus } from '../api/queries.ts';
import { COPY } from '../content/copy.ts';
import styles from './TestModeBanner.module.css';

/**
 * A band above the header while payments are in test mode (milestone 14e): nothing is
 * charged, and Stripe only accepts its test cards, so visitors are told which one to use.
 * It reads the shop status the header already fetches, and is gone once payments are live.
 */
export function TestModeBanner() {
  const status = useShopStatus();
  if (!status.data?.testPayments) return null;

  const copy = COPY.testModeBanner;
  return (
    <aside className={styles.banner} aria-label="Test mode">
      <p className={styles.text}>
        <strong>{copy.label}</strong> {copy.text} <span className={styles.card}>{copy.card}</span>{' '}
        {copy.after}
      </p>
    </aside>
  );
}
