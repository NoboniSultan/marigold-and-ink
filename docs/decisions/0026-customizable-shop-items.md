# 26. Customizable shop items

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The owner is adding Hand-Painted Sunglasses ($10) and greeting cards ($5) to the shop. Customers can ask for their own colors or design on both. Until now, a shop item was sold exactly as listed: the cart held only an option and a quantity, and nothing connected a customer's wishes to their order. The owner also wants customers to be able to send a photo of the design they have in mind.

The owner decided (2026-11-30) to go with the recommendations below. They also chose "all shop sales are final, except damage or loss" for the terms, and no local pickup for now.

## Decision

- **The owner marks a product customizable** (`products.customizable`, a checkbox in Admin → Shop). Only those products show the box "Your preferred colors or design (optional)", on the product page and in the cart.
- **One optional request per cart line**, plain text up to 500 characters. It's kept in the browser cart with the line and sent at checkout. Checkout refuses a request on an item that isn't customizable (422 `CUSTOMIZATION_NOT_ALLOWED`), checking again under the stock locks in case the owner changed the product meanwhile.
- **The order keeps its own copy.** `order_items.customizable` and `order_items.customization` are copied at checkout, like the item's name and price, so a later change to the product doesn't change what was ordered. A check (`order_items_customization_check`) allows a request only on a customizable item.
- **Stock still means "how many I'm willing to make"**, and each product's description says how long a made-to-order piece takes. No new fields for either.
- **The request isn't sent to Stripe.** It appears in the customer's confirmation email and on their order page.
- **The owner is emailed when an order is paid** ("New order #N", one per admin account, queued in the payment's transaction like the confirmation). It lists the items and any requests, so a custom piece can be started without opening the site. Unlike message emails (ADR 0025), it includes the request text, which is short and is what the owner needs to start the piece.
- **Customers add photos after checkout, on the order page**, not in the cart. The cart lives in the browser with no account or order behind it, so photos uploaded there could be left with nothing to belong to. On the order there's an owner, an item, and a clear end.
  - Up to 3 photos per customizable item, 15 MB each, checked and re-encoded like commission reference photos (`filesService.prepareCustomerPhoto`: upright, at most 2400 px, JPEG, no metadata). Kept in the private R2 bucket under `orders/{id}/items/{itemId}/`, read through signed links that expire in 10 minutes.
  - They can be added or removed while the order is paid and not yet sent (`photosOpen`, 409 `PHOTOS_CLOSED` after that). The count is checked under the order's row lock. The admin sees them on the order page and can remove any.
  - A new table, `order_item_photos`, rather than the commission `files` table: those rows belong to a commission (`commission_id NOT NULL`) and follow its keeping rules.
  - Deleted 90 days after the order is delivered or refunded (the files sweep runs this too), and with the customer's account. Account deletion also clears the requests from the client's order items; the items stay as records.
- **The rules are pure** (`orderPhotos.rules.ts`, and `mergeLines` in `orders.rules.ts`) and held at 100% coverage.

## Consequences

- The owner can sell made-to-order pieces through the shop, and sees each customer's wishes in one email.
- A customer can't attach a photo before paying. The product page tells them they can add photos after checkout.
- If two cart lines for the same option each had a request (possible only by editing the browser's storage), the first is kept.
- Photos in messages, or a photo before checkout, would need more work and aren't planned.
