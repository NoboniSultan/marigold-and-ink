/**
 * Test or real money (milestone 14c, ADR 0027). PAYMENTS_MODE decides it, and the config
 * makes every key agree. Payments and orders are marked with the mode they were taken in;
 * reports, the public tree count, and tree requests only count the current mode's records,
 * so the test payments made before going live never look like income or turn into real
 * trees.
 */
import { config } from '../config/env.js';

/** True when payments take real money (PAYMENTS_MODE=live, production only). */
export function isLive(): boolean {
  return config.stripe?.mode === 'live';
}
