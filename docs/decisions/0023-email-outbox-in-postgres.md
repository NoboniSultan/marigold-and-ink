# 23. Emails through an outbox in Postgres

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

Milestone 13 adds commission emails:
- to the client: quote sent, deposit received, work started, ready for final payment, final payment received, canceled, refunded, shipped, delivered;
- to the owner: a new request, a revision asked for, a cancellation, a payment received.

Today the site's shipping and order emails are sent once, right after the change commits. If the email service fails at that moment, the email is lost.

The backlog planned BullMQ on Redis for background jobs. But production has no Redis: `render.yaml` defines none. Render's free Key Value (Redis-compatible) tier keeps nothing across restarts, and the persistent tier is paid. A job queued in Redis also can't join the database transaction that makes the change, so an email could be queued for a change that then rolls back, or the change could commit and its email never be queued.

The owner decided (2026-11-28):
- emails go through an **outbox table in Postgres**;
- the existing shipping, order, and delivery-problem emails move onto it (sign-up and login codes stay direct, since the person is waiting for them);
- emails are deleted **30 days** after they're sent or given up on;
- deleting an account removes that person's emails;
- every new email's wording is a `PLACEHOLDER` until the owner writes it, and isn't sent in production until then;
- reminders (payment, quote expiry) wait for milestone 13b, since they need the owner's values.

## Decision

- **The outbox** (`email_outbox`) holds each email to send: the recipient, the message, and its state (`pending`, `sent`, `failed`), with the number of attempts and when to try next.
- **Queued in the same transaction as the change.** For commissions this happens in `applyTransition`, which already locks the row and writes the event. An email exists exactly when its change committed.
- **Sending:**
  - right after the commit, and from a one-minute timer in the web server (as the existing sweeps run);
  - a failure is retried after 1 minute, 5 minutes, 30 minutes, 2 hours, then 12 hours;
  - after 6 attempts the email is marked `failed` and logged.
- **No new service:** the outbox lives in the existing Neon database. While Render's free server sleeps, retries wait until it wakes.
- **Retention:** sent and failed rows are deleted after 30 days, by a daily cleanup.
- **`REDIS_URL` stays optional.** Redis isn't used, and the backlog's BullMQ plan is dropped.

## Consequences

- An email is never lost to a passing outage, and never sent for a change that rolled back. Since it's sent after the commit and marked sent afterwards, a crash in between can send it twice; for these emails that's rare and harmless.
- The outbox holds email addresses and message text for up to 30 days. It's listed in the privacy inventory, and account deletion clears it.
- Sending is delayed while the server is asleep. That's acceptable for status emails; codes stay direct.
- Moving to a paid worker or a job library later only changes who runs the sender, not how emails are queued.
