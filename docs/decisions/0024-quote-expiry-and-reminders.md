# 24. Quote expiry and reminders

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

The terms of service (section 3B) say a quote is valid for 14 calendar days, and that after it expires "we may require you to submit a new request". The site didn't enforce this: a quote stayed payable until someone canceled the request. Nothing reminded a client of a quote about to expire, or of a final payment left waiting, although the proposal (6.7) lists payment reminders. Milestone 13 built the email outbox (ADR 0023) these reminders need.

The owner decided (2026-11-29):
- When a quote expires, the request is **closed automatically**: the system cancels it, the client is invited to send a new request, and the owner is told.
- The client is reminded **3 days before** a quote expires.
- A final payment left waiting is reminded after **7 and 14 days**, and the second reminder also alerts the owner.
- The wording of the three new client emails is the owner's.

## Decision

- **The deadline is kept on the commission.** `commissions.quote_expires_at` is set when the quote is sent (`sent_at` + 14 days), so payments, the commission page, and the sweep read it without touching quotes. `commissions_quote_expires_check` requires it while quoted.
  - Quotes already sent when this was deployed got 14 days from the deploy, so nothing expired at once.
- **Paying an expired quote is refused** (409 `QUOTE_EXPIRED`).
  - A deposit page opened near the deadline closes with the quote, or after Stripe's 30-minute minimum if that's later.
  - So money can't arrive for an expired quote. If it ever did (a race with the webhook), the existing "paid for a canceled commission" refund applies.
- **The state machine** lets the system cancel a quoted commission (`quoted → canceled`). That's the only cancel the system makes, so its emails are "quote expired" to the client and an alert to the owner.
- **The reminder sweep** (`modules/reminders/`) runs at startup and every hour:
  - Each commission is handled in its own transaction: locked, checked again, the reminder recorded, and its emails queued in the outbox.
  - `commission_reminders` (unique per commission and kind) makes each reminder go out once, even with two sweeps.
  - An expired quote with a deposit page still open waits for that page to close. A page past its own time counts as closed, even if Stripe's webhook never came.
  - If the server slept through the 7-day reminder, only the 14-day one is sent, so the client never gets two at once.
- **The timing lives in pure rules** (`reminders.rules.ts`, 100% coverage).
  - `QUOTE_VALID_DAYS` matches the terms, so changing it means changing the terms too.
  - The "3 more days" in the reminder's wording matches `QUOTE_REMINDER_DAYS_BEFORE`.

## Consequences

- The site now does what the terms say, and clients get a reminder instead of a silent expiry.
- Expiring means canceling. To change a price after sending, the owner still cancels and quotes again: the "revise quote" flow stays in the backlog.
- Reminders run while the server is awake. On Render's free plan they can be up to about an hour late after it wakes, which is fine for reminders measured in days.
