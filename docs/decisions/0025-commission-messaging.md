# 25. Commission messaging

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

The proposal (6.7) gives each commission a message thread between the owner and the client, with an email when a new message arrives. The site had none: questions and revision details went through personal email, away from the commission. The `messages` table has existed since milestone 2 (commission, sender, body, `read_at`). The email outbox (ADR 0023) can send the new-message emails.

The owner decided (2026-11-29) to go with the recommendations below, and wrote the thread's wording, the email, and the privacy policy's new section.

## Decision

- **Who and when.** The commission's client and the studio (the admin) can write at every stage. A canceled or refunded request keeps its thread, read-only (409 `MESSAGES_CLOSED`). A delivered commission stays open for questions about the piece. The rules are pure (`messages.rules.ts`, 100% coverage).
- **Plain text,** 1 to 5,000 characters (`messages_body_length_check`, and the API). No attachments, editing, or deleting: reference photos already have their own place, and an unchangeable thread is a fair record for both sides.
- **The studio is one side.** A message's side comes from its sender: the commission's client, or else the studio. The client sees the owner's messages signed "Marigold & Ink"; the owner sees the client's name. Each side sees its own as "You".
- **Read and unread.** Opening the thread marks the other side's messages read (`POST /commissions/:id/messages/read`), and replying does too. `GET /messages/unread` counts unread messages per commission for the badges on the account page and the admin list. It's its own endpoint rather than a field on the commission lists, so the commissions module doesn't depend on messaging.
- **Emails don't pile up.** A message emails the other side only when it had nothing unread from this side in the thread. Once they read it, the next message emails them again. The check, the insert, and the queued email run under the commission's row lock, so two messages at once can't both email.
- **The email doesn't include the message.** It says one is waiting and links to the thread, so the text stays on the site and isn't sent to Resend. It also brings the reply back to the thread.
- **No live connection.** An open thread and the unread counts refresh every 30 seconds and when the tab regains focus. That's enough for a conversation about a commission, and it suits a free Render instance that sleeps.
- **Limits.** 20 messages per 10 minutes per account (in memory, like the other limits).
- **Privacy.** Account deletion removes the threads on the client's commissions, both sides, like the commission notes and reference photos. The data download includes each thread. The privacy policy has a new section 1G.

## Consequences

- Conversations about a commission happen next to it, and both sides get an email without being flooded.
- A thread shows the latest 100 messages; older ones aren't shown on the page yet (they're in the data download). Attachments in messages, "seen" indicators, and live updates are in the backlog.
- Deleting an account removes the owner's side of those conversations too. A paid commission still in progress blocks deletion anyway, so this only affects finished or unpaid requests.
