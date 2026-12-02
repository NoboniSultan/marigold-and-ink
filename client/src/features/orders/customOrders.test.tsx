/**
 * Customizable shop items (milestone 14b): the request box on the product page and in the
 * cart, the request sent at checkout, and the customer's photos on the order page.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CartPreview, Order, OrderPhotosResponse, PricedLine } from '@shared/types/order.ts';
import type { Product } from '@shared/types/shop.ts';
import type { Call, MockResponse } from '../../test/utils.tsx';
import { USER, SIGNED_OUT, mockApi, renderRoute } from '../../test/utils.tsx';

vi.mock('../cart/goTo.ts', () => ({ goTo: vi.fn() }));
const { goTo } = await import('../cart/goTo.ts');

const CART_KEY = 'marigold-cart-v1';
const storedCart = () => JSON.parse(window.localStorage.getItem(CART_KEY) ?? '[]');

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(goTo).mockClear();
});

const photo = {
  id: 1,
  smallUrl: '/media/shop/products/1/0000000000000001-small.webp',
  largeUrl: '/media/shop/products/1/0000000000000001-large.webp',
  width: 1600,
  height: 1200,
  altText: 'Sunglasses',
};

const PRODUCT: Product = {
  slug: 'hand-painted-sunglasses',
  name: 'Hand-Painted Sunglasses',
  category: 'upcycled',
  priceFromCents: 1000,
  priceToCents: 1000,
  available: true,
  oneOfAKind: false,
  photo,
  pickupOnly: false,
  customizable: true,
  description: '',
  materials: null,
  dimensions: null,
  variants: [{ id: 21, name: 'Pair', priceCents: 1000, available: true }],
  photos: [photo],
};

const LINE: PricedLine = {
  variantId: 21,
  productSlug: 'hand-painted-sunglasses',
  productName: 'Hand-Painted Sunglasses',
  variantName: 'Pair',
  unitPriceCents: 1000,
  quantity: 1,
  lineCents: 1000,
  available: 5,
  ok: true,
  photo,
  customizable: true,
};

const PREVIEW: CartPreview = {
  lines: [LINE],
  unavailable: [],
  subtotalCents: 1000,
  currency: 'usd',
  ready: true,
  delivery: 'pickup',
};

const ORDER: Order = {
  id: 42,
  status: 'paid',
  items: [
    {
      id: 7,
      variantId: 21,
      productName: 'Hand-Painted Sunglasses',
      variantName: 'Pair',
      unitPriceCents: 1000,
      quantity: 1,
      lineCents: 1000,
      customizable: true,
      customization: 'Marigold and blue',
    },
  ],
  subtotalCents: 1000,
  shippingCents: 0,
  taxCents: 0,
  totalCents: 1000,
  pickup: true,
  shipment: null,
  currency: 'usd',
  refundedCents: 0,
  checkoutUrl: null,
  checkoutExpiresAt: null,
  paidAt: '2026-11-30T12:00:00.000Z',
  createdAt: '2026-11-30T11:55:00.000Z',
};

const photos = (overrides: Partial<OrderPhotosResponse['meta']> = {}): OrderPhotosResponse => ({
  data: [
    {
      id: 3,
      orderItemId: 7,
      originalFilename: 'idea.jpg',
      width: 800,
      height: 600,
      createdAt: '2026-11-30T12:05:00.000Z',
      url: 'https://storage.test/orders/42/items/7/a.jpg',
    },
  ],
  meta: { enabled: true, open: true, limitPerItem: 3, maxBytes: 15 * 1024 * 1024, ...overrides },
});

function api(extra: (call: Call) => MockResponse | undefined = () => undefined) {
  return mockApi((call) => {
    const answer = extra(call);
    if (answer) return answer;
    if (call.path === '/auth/session') return USER ? { body: { data: USER } } : SIGNED_OUT;
    if (call.path === '/shop') return { body: { data: { open: true } } };
    if (call.path === `/shop/products/${PRODUCT.slug}`) return { body: { data: PRODUCT } };
    if (call.path === '/cart/preview') return { body: { data: PREVIEW } };
    if (call.path === '/orders/42') return { body: { data: ORDER } };
    return undefined;
  });
}

describe('asking for colors or a design', () => {
  it('keeps the request with the item when it is added to the cart', async () => {
    const user = userEvent.setup();
    api();
    renderRoute(`/shop/${PRODUCT.slug}`);

    await user.type(
      await screen.findByLabelText('Your preferred colors or design (optional)'),
      'Sunflowers',
    );
    await user.click(screen.getByRole('button', { name: 'Add to cart' }));

    expect(storedCart()).toEqual([{ variantId: 21, quantity: 1, customization: 'Sunflowers' }]);
  });

  it('shows no box on an item that cannot be customized', async () => {
    api((call) =>
      call.path === `/shop/products/${PRODUCT.slug}`
        ? { body: { data: { ...PRODUCT, customizable: false } } }
        : undefined,
    );
    renderRoute(`/shop/${PRODUCT.slug}`);

    await screen.findByRole('button', { name: 'Add to cart' });
    expect(screen.queryByLabelText(/Your preferred colors or design/)).not.toBeInTheDocument();
  });

  it('edits the request in the cart without pricing it again, and sends it at checkout', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      CART_KEY,
      JSON.stringify([{ variantId: 21, quantity: 1, customization: 'Red' }]),
    );
    const calls = api((call) =>
      call.path === '/orders' && call.method === 'POST'
        ? { status: 201, body: { data: { orderId: 42, url: 'https://checkout.stripe.test/1' } } }
        : undefined,
    );
    renderRoute('/cart');

    const items = await screen.findByRole('list', { name: 'Items' });
    const box = within(items).getByLabelText('Your preferred colors or design (optional)');
    expect(box).toHaveValue('Red');
    await user.clear(box);
    await user.type(box, 'Green dots');
    expect(storedCart()).toEqual([{ variantId: 21, quantity: 1, customization: 'Green dots' }]);
    expect(calls.filter((c) => c.path === '/cart/preview')).toHaveLength(1);
    expect(calls.find((c) => c.path === '/cart/preview')?.body).toEqual({
      items: [{ variantId: 21, quantity: 1 }],
    });

    await user.click(screen.getByRole('button', { name: 'Check out' }));
    await waitFor(() => expect(goTo).toHaveBeenCalled());
    expect(calls.find((c) => c.path === '/orders' && c.method === 'POST')?.body).toEqual({
      items: [{ variantId: 21, quantity: 1, customization: 'Green dots' }],
    });
  });
});

describe('photos on the order page', () => {
  it('shows the request and photos, and uploads more', async () => {
    const user = userEvent.setup();
    const calls = api((call) => {
      if (call.path === '/orders/42/photos') return { body: photos() };
      if (call.path === '/orders/42/items/7/photos') {
        return { status: 201, body: { data: photos().data[0] } };
      }
      return undefined;
    });
    renderRoute('/orders/42');

    expect(await screen.findByText('Your request: Marigold and blue')).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'idea.jpg' })).toHaveAttribute(
      'src',
      'https://storage.test/orders/42/items/7/a.jpg',
    );

    await user.upload(screen.getByLabelText('Add photos for Hand-Painted Sunglasses'), [
      new File([new Uint8Array(100)], 'sketch.jpg', { type: 'image/jpeg' }),
    ]);
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.path === '/orders/42/items/7/photos')).toBe(
        true,
      ),
    );
  });

  it('removes a photo while the order is open', async () => {
    const user = userEvent.setup();
    const calls = api((call) => {
      if (call.path === '/orders/42/photos') return { body: photos() };
      if (call.path === '/orders/42/photos/3') return { status: 204 };
      return undefined;
    });
    renderRoute('/orders/42');

    await user.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'DELETE' && c.path === '/orders/42/photos/3')).toBe(
        true,
      ),
    );
  });

  it('only shows the photos once the order is sent', async () => {
    api((call) =>
      call.path === '/orders/42/photos' ? { body: photos({ open: false }) } : undefined,
    );
    renderRoute('/orders/42');

    expect(await screen.findByRole('img', { name: 'idea.jpg' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Add photos for/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });
});

describe('sales tax (milestone 14d)', () => {
  it('says tax is added on the payment page while Stripe Tax is on', async () => {
    window.localStorage.setItem(CART_KEY, JSON.stringify([{ variantId: 21, quantity: 1 }]));
    api((call) =>
      call.path === '/shop' ? { body: { data: { open: true, salesTax: true } } } : undefined,
    );
    renderRoute('/cart');

    expect(
      await screen.findByText(/Sales tax, where it applies, is added on the payment page\./),
    ).toBeInTheDocument();
  });

  it('shows the tax on the order, in the total', async () => {
    api((call) =>
      call.path === '/orders/42'
        ? { body: { data: { ...ORDER, taxCents: 80, totalCents: 1080 } } }
        : call.path === '/orders/42/photos'
          ? { body: photos() }
          : undefined,
    );
    renderRoute('/orders/42');

    const row = (await screen.findByText('Sales tax')).closest('tr')!;
    expect(row).toHaveTextContent('$0.80');
    expect(screen.getByText('Total').closest('tr')).toHaveTextContent('$10.80');
  });
});
