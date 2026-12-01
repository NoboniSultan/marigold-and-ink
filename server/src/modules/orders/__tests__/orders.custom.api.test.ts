/**
 * Customizable shop items (milestone 14b, ADR 0026): the owner marks a product customizable,
 * a customer asks for colors or a design at checkout, the owner is told when it's paid, and
 * the customer adds photos of what they have in mind. Fake Stripe, email, and storage.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../app.js';
import { pool } from '../../../db/pool.js';
import { truncateAllTables } from '../../../../tests/setup/database.js';
import {
  createOrder,
  createOrderItem,
  createOrderItemPhoto,
  createProduct,
  createProductPhoto,
  createUser,
  createVariant,
} from '../../../../tests/factories/index.js';
import { loggedInAgent, TRUSTED_ORIGIN } from '../../../../tests/helpers/auth.js';
import { fakeEmail } from '../../../../tests/helpers/email.ts';
import { fakeStorage } from '../../../../tests/helpers/storage.ts';
import { PDF, jpegWithExif } from '../../../../tests/helpers/images.ts';
import { checkoutCompleted, fakeStripe, postWebhook } from '../../../../tests/helpers/stripe.ts';
import { purgeExpiredOrderPhotos } from '../orderPhotos.service.ts';
import { PHOTO_KEEP_DAYS, PHOTO_LIMIT } from '../orderPhotos.rules.ts';

type Agent = ReturnType<typeof request.agent>;
type AnyAgent = Agent | ReturnType<typeof request>;

let stripe: ReturnType<typeof fakeStripe>;
let email: ReturnType<typeof fakeEmail>;
let storage: ReturnType<typeof fakeStorage>;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  await truncateAllTables();
  stripe = fakeStripe();
  email = fakeEmail();
  storage = fakeStorage();
  app = createApp({
    adapters: {
      email: email.sender,
      google: null,
      payments: stripe.gateway,
      storage: storage.storage,
    },
    shopOpen: true,
  });
});

/** A published pickup-only product with one $10 option (pickup keeps shipping out of it). */
async function forSale({ customizable = true, name = 'Hand-Painted Sunglasses' } = {}) {
  const product = await createProduct({ name, published: true, pickupOnly: true, customizable });
  const variant = await createVariant({ productId: product.id, priceCents: 1000, stock: 5 });
  await createProductPhoto({ productId: product.id });
  return { product, id: Number(variant.id) };
}

let intents = 0;
/** A paid order row (no checkout), for a client. */
const paidRow = (clientId: number) =>
  createOrder({
    clientId,
    status: 'paid',
    paidAt: new Date(),
    stripePaymentIntentId: `pi_test_row_${(intents += 1)}`,
  });

const checkout = (agent: AnyAgent, items: unknown) =>
  agent.post('/api/v1/orders').set('Origin', TRUSTED_ORIGIN).send({ items });
const sessionFor = (orderId: number) => `cs_test_order-checkout-${orderId}`;

/** A client's paid order of one customizable item, with a request. */
async function paidOrder({ request: text = 'Marigold and deep blue, please' } = {}) {
  const item = await forSale();
  const client = await loggedInAgent(app);
  const res = await checkout(client.agent, [
    { variantId: item.id, quantity: 1, customization: text },
  ]);
  expect(res.status).toBe(201);
  const orderId = res.body.data.orderId as number;
  await postWebhook(app, checkoutCompleted({ sessionId: sessionFor(orderId), amountCents: 1000 }));
  const itemId = Number(
    (await pool.query('SELECT id FROM order_items WHERE order_id = $1', [orderId])).rows[0].id,
  );
  return { client, orderId, itemId };
}

const upload = (agent: AnyAgent, orderId: number, itemId: number, body: Buffer) =>
  agent
    .post(`/api/v1/orders/${orderId}/items/${itemId}/photos`)
    .set('Origin', TRUSTED_ORIGIN)
    .set('Content-Type', 'application/octet-stream')
    .set('X-Filename', encodeURIComponent('my design.jpg'))
    .send(body);

describe('admin: marking a product customizable', () => {
  it('saves the flag, and the shop shows it', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const created = await agent
      .post('/api/v1/admin/shop/products')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ name: 'Greeting Card', category: 'cards', customizable: true });
    expect(created.status).toBe(201);
    expect(created.body.data.customizable).toBe(true);

    const changed = await agent
      .patch(`/api/v1/admin/shop/products/${created.body.data.id}`)
      .set('Origin', TRUSTED_ORIGIN)
      .send({ customizable: false });
    expect(changed.status).toBe(200);
    expect(changed.body.data.customizable).toBe(false);
  });

  it('refuses a flag that is not a boolean', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const res = await agent
      .post('/api/v1/admin/shop/products')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ name: 'Greeting Card', category: 'cards', customizable: 'yes' });
    expect(res.status).toBe(400);
  });

  it('shows customizable on the product page and in the cart', async () => {
    const item = await forSale();
    const page = await request(app).get(`/api/v1/shop/products/${item.product.slug}`);
    expect(page.body.data.customizable).toBe(true);
    const cart = await request(app)
      .post('/api/v1/cart/preview')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ items: [{ variantId: item.id, quantity: 1, customization: 'Green' }] });
    expect(cart.status).toBe(200);
    expect(cart.body.data.lines[0].customizable).toBe(true);
  });
});

describe('checkout with a request', () => {
  it('keeps the request on the order, and leaves it out of Stripe', async () => {
    const { client, orderId } = await paidOrder({ request: '  Sunflowers on the arms  ' });

    const res = await client.agent.get(`/api/v1/orders/${orderId}`);
    expect(res.body.data.items[0]).toMatchObject({
      customizable: true,
      customization: 'Sunflowers on the arms',
    });
    const sent = JSON.stringify(stripe.calls);
    expect(sent).not.toContain('Sunflowers');
  });

  it('treats an empty box as no request', async () => {
    const item = await forSale();
    const { agent } = await loggedInAgent(app);
    const res = await checkout(agent, [{ variantId: item.id, quantity: 1, customization: '  ' }]);
    expect(res.status).toBe(201);
    const { rows } = await pool.query('SELECT customization FROM order_items');
    expect(rows[0].customization).toBeNull();
  });

  it('refuses a request on an item that cannot be customized (422)', async () => {
    const item = await forSale({ customizable: false });
    const { agent } = await loggedInAgent(app);
    const res = await checkout(agent, [{ variantId: item.id, quantity: 1, customization: 'Red' }]);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CUSTOMIZATION_NOT_ALLOWED');
    expect((await pool.query('SELECT count(*)::int AS n FROM orders')).rows[0].n).toBe(0);
  });

  it('refuses a request over 500 characters (400)', async () => {
    const item = await forSale();
    const { agent } = await loggedInAgent(app);
    const res = await checkout(agent, [
      { variantId: item.id, quantity: 1, customization: 'x'.repeat(501) },
    ]);
    expect(res.status).toBe(400);
  });

  it('needs an account (401)', async () => {
    const item = await forSale();
    const res = await checkout(request(app), [
      { variantId: item.id, quantity: 1, customization: 'Red' },
    ]);
    expect(res.status).toBe(401);
  });
});

describe('when the order is paid', () => {
  it('emails the owner the items and requests, and the customer their request', async () => {
    await createUser({ role: 'admin', email: 'owner@example.test', displayName: 'Owner' });
    const { client, orderId } = await paidOrder();
    await app.locals.sendEmails();

    const owner = email.sent.find((m) => m.to === 'owner@example.test')!;
    expect(owner.subject).toBe(`New order #${orderId}`);
    expect(owner.text).toContain('1 × Hand-Painted Sunglasses');
    expect(owner.text).toContain('Request: Marigold and deep blue, please');
    expect(owner.text).toContain(`/admin/orders/${orderId}`);

    const confirmation = email.sent.find((m) => m.to === client.user.email)!;
    expect(confirmation.subject).toBe('Thank you for your order');
    expect(confirmation.text).toContain('Your request: Marigold and deep blue, please');
    expect(confirmation.text).toContain('add up to 3 photos');
    expect(confirmation.text).not.toContain('PLACEHOLDER');
  });
});

describe('POST /orders/:id/items/:itemId/photos', () => {
  it('stores the photo as JPEG with no metadata, and lists it for the client and the admin', async () => {
    const { client, orderId, itemId } = await paidOrder();

    const res = await upload(client.agent, orderId, itemId, await jpegWithExif(3000, 2000));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      orderItemId: itemId,
      originalFilename: 'my design.jpg',
      width: 2400,
      height: 1600,
    });
    const [key] = [...storage.objects.keys()];
    expect(key).toMatch(new RegExp(`^orders/${orderId}/items/${itemId}/.+\\.jpg$`));
    expect(storage.objects.get(key!)!.body.includes(Buffer.from('secret camera owner'))).toBe(
      false,
    );

    const mine = await client.agent.get(`/api/v1/orders/${orderId}/photos`);
    expect(mine.status).toBe(200);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.meta).toMatchObject({ enabled: true, open: true, limitPerItem: PHOTO_LIMIT });

    const { agent: admin } = await loggedInAgent(app, { role: 'admin' });
    const theirs = await admin.get(`/api/v1/orders/${orderId}/photos`);
    expect(theirs.body.data).toHaveLength(1);
  });

  it(`takes at most ${PHOTO_LIMIT} photos per item (422)`, async () => {
    const { client, orderId, itemId } = await paidOrder();
    for (let i = 0; i < PHOTO_LIMIT; i += 1) {
      expect((await upload(client.agent, orderId, itemId, await jpegWithExif())).status).toBe(201);
    }
    const res = await upload(client.agent, orderId, itemId, await jpegWithExif());
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('PHOTO_LIMIT');
    expect(storage.objects.size).toBe(PHOTO_LIMIT); // the refused one was removed again
  });

  it('refuses a file that is not a photo (400)', async () => {
    const { client, orderId, itemId } = await paidOrder();
    const res = await upload(client.agent, orderId, itemId, PDF);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(res.body.error.message).toMatch(/^A photo must be/);
  });

  it('refuses an item that is not customizable (422)', async () => {
    const plain = await forSale({ customizable: false, name: 'Stickers' });
    const { agent, user } = await loggedInAgent(app);
    const order = await paidRow(user.id);
    const item = await createOrderItem({ orderId: order.id, variantId: plain.id });
    const res = await upload(agent, Number(order.id), Number(item.id), await jpegWithExif());
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ITEM_NOT_CUSTOMIZABLE');
  });

  it('refuses once the order is on its way (409)', async () => {
    const { client, orderId, itemId } = await paidOrder();
    await pool.query("UPDATE orders SET status = 'shipped' WHERE id = $1", [orderId]);
    const res = await upload(client.agent, orderId, itemId, await jpegWithExif());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PHOTOS_CLOSED');
  });

  it("refuses another client's order (403) and an item from another order (404)", async () => {
    const { orderId, itemId } = await paidOrder();
    const { agent: other, user } = await loggedInAgent(app);
    expect((await upload(other, orderId, itemId, await jpegWithExif())).status).toBe(403);

    const own = await paidRow(user.id);
    const res = await upload(other, Number(own.id), itemId, await jpegWithExif());
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ORDER_ITEM_NOT_FOUND');
  });

  it('needs an account (401)', async () => {
    const { orderId, itemId } = await paidOrder();
    expect((await upload(request(app), orderId, itemId, await jpegWithExif())).status).toBe(401);
  });

  it('answers 503 while storage is not set up', async () => {
    const { client, orderId, itemId } = await paidOrder();
    const noStorage = createApp({
      adapters: { email: null, google: null, payments: null, storage: null },
      shopOpen: true,
    });
    const agent = request.agent(noStorage);
    await agent
      .post('/api/v1/auth/login')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ email: client.user.email, password: client.user.password });
    const res = await upload(agent, orderId, itemId, await jpegWithExif());
    expect(res.status).toBe(503);
    const list = await agent.get(`/api/v1/orders/${orderId}/photos`);
    expect(list.body).toMatchObject({ data: [], meta: { enabled: false } });
  });
});

describe('GET /orders/:id/photos', () => {
  it("refuses another client's order (403), and needs an account (401)", async () => {
    const { orderId } = await paidOrder();
    const { agent: other } = await loggedInAgent(app);
    expect((await other.get(`/api/v1/orders/${orderId}/photos`)).status).toBe(403);
    expect((await request(app).get(`/api/v1/orders/${orderId}/photos`)).status).toBe(401);
  });

  it('answers 404 for an order that does not exist, and 400 for a bad ID', async () => {
    const { agent } = await loggedInAgent(app);
    expect((await agent.get('/api/v1/orders/999999/photos')).status).toBe(404);
    expect((await agent.get('/api/v1/orders/abc/photos')).status).toBe(400);
  });
});

describe('DELETE /orders/:id/photos/:photoId', () => {
  const remove = (agent: AnyAgent, orderId: number, photoId: number) =>
    agent.delete(`/api/v1/orders/${orderId}/photos/${photoId}`).set('Origin', TRUSTED_ORIGIN);

  it('lets the client remove their photo while the order is open', async () => {
    const { client, orderId, itemId } = await paidOrder();
    const added = await upload(client.agent, orderId, itemId, await jpegWithExif());
    const res = await remove(client.agent, orderId, added.body.data.id);
    expect(res.status).toBe(204);
    expect(storage.objects.size).toBe(0);
    expect((await pool.query('SELECT count(*)::int AS n FROM order_item_photos')).rows[0].n).toBe(
      0,
    );
  });

  it('refuses the client once the order is sent (409), but lets the admin', async () => {
    const { client, orderId, itemId } = await paidOrder();
    const added = await upload(client.agent, orderId, itemId, await jpegWithExif());
    await pool.query("UPDATE orders SET status = 'shipped' WHERE id = $1", [orderId]);
    expect((await remove(client.agent, orderId, added.body.data.id)).status).toBe(409);

    const { agent: admin } = await loggedInAgent(app, { role: 'admin' });
    expect((await remove(admin, orderId, added.body.data.id)).status).toBe(204);
  });

  it('refuses another client (403), a photo from another order (404), and no account (401)', async () => {
    const { client, orderId, itemId } = await paidOrder();
    const added = await upload(client.agent, orderId, itemId, await jpegWithExif());
    const { agent: other, user } = await loggedInAgent(app);
    expect((await remove(other, orderId, added.body.data.id)).status).toBe(403);

    const own = await paidRow(user.id);
    expect((await remove(other, Number(own.id), added.body.data.id)).status).toBe(404);
    expect((await remove(request(app), orderId, added.body.data.id)).status).toBe(401);
  });
});

describe('keeping photos', () => {
  async function endedOrder(daysAgo: number) {
    const photo = await createOrderItemPhoto();
    const { rows } = await pool.query('SELECT order_id FROM order_items WHERE id = $1', [
      photo.order_item_id,
    ]);
    const orderId = rows[0].order_id;
    await pool.query(
      `UPDATE orders SET status = 'delivered', paid_at = now(), stripe_payment_intent_id = $2
        WHERE id = $1`,
      [orderId, `pi_test_row_${(intents += 1)}`],
    );
    await pool.query(
      `INSERT INTO order_events (order_id, from_status, to_status, actor_type, created_at)
       VALUES ($1, 'shipped', 'delivered', 'system', now() - make_interval(days => $2))`,
      [orderId, daysAgo],
    );
    storage.objects.set(photo.storage_key, { body: Buffer.from('x'), contentType: 'image/jpeg' });
    return photo;
  }

  it(`deletes photos ${PHOTO_KEEP_DAYS} days after the order is delivered`, async () => {
    const old = await endedOrder(PHOTO_KEEP_DAYS + 1);
    const recent = await endedOrder(PHOTO_KEEP_DAYS - 1);
    const open = await createOrderItemPhoto(); // a pending order: kept

    expect(await purgeExpiredOrderPhotos(storage.storage)).toBe(1);
    const { rows } = await pool.query('SELECT id FROM order_item_photos ORDER BY id');
    expect(rows.map((r) => Number(r.id))).toEqual([Number(recent.id), Number(open.id)]);
    expect(storage.objects.has(old.storage_key)).toBe(false);
  });

  it('keeps the rows when storage fails, and does nothing without storage', async () => {
    await endedOrder(PHOTO_KEEP_DAYS + 1);
    storage.failNext.remove = true;
    expect(await purgeExpiredOrderPhotos(storage.storage)).toBe(0);
    expect(await purgeExpiredOrderPhotos(null)).toBe(0);
    expect((await pool.query('SELECT count(*)::int AS n FROM order_item_photos')).rows[0].n).toBe(
      1,
    );
  });

  it('removes the photos and requests with the account', async () => {
    const { client, orderId, itemId } = await paidOrder();
    await upload(client.agent, orderId, itemId, await jpegWithExif());

    const res = await client.agent
      .delete('/api/v1/users/me')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ password: client.user.password });
    expect(res.status).toBe(204);
    expect(storage.objects.size).toBe(0);
    expect((await pool.query('SELECT count(*)::int AS n FROM order_item_photos')).rows[0].n).toBe(
      0,
    );
    const { rows } = await pool.query('SELECT customization FROM order_items');
    expect(rows[0].customization).toBeNull();
  });
});
