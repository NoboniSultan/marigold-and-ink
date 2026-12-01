import express, { Router } from 'express';
import { optionalAuth, requireAuth } from '../../middleware/auth.js';
import { uploadRateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import * as ordersController from './orders.controller.ts';
import {
  adminOrdersQuery,
  cartBody,
  checkoutBody,
  labelBody,
  markBody,
  myOrdersQuery,
  orderItemParams,
  orderParams,
  orderPhotoParams,
  refundBody,
  shippingOptionsBody,
} from './orders.validation.ts';

/** Mounted at /cart: prices a cart (public once the shop is open; the admin before). */
export const cartRouter = Router();
cartRouter.post('/preview', optionalAuth, validate({ body: cartBody }), ordersController.preview);
// Live shipping options need an account (checkout does too), so prices aren't fetched for
// anyone who asks.
cartRouter.post(
  '/shipping-options',
  requireAuth,
  validate({ body: shippingOptionsBody }),
  ordersController.shippingOptions,
);

/** Mounted at /orders: checkout, and the logged-in client's own orders. */
export const ordersRouter = Router();
ordersRouter.use(requireAuth);
ordersRouter.post('/', validate({ body: checkoutBody }), ordersController.checkout);
ordersRouter.get('/', validate({ query: myOrdersQuery }), ordersController.mine);
// Registered before '/:id' so "address" isn't read as an order ID.
ordersRouter.get('/address', ordersController.lastAddress);
ordersRouter.get('/:id', validate({ params: orderParams }), ordersController.get);

// Photos for customizable items (milestone 14b): the order's client, or the admin (the
// service checks which). An upload is the image itself as the body, capped a little above
// the 15 MB limit so the service can answer with a clear message.
ordersRouter.get('/:id/photos', validate({ params: orderParams }), ordersController.listPhotos);
ordersRouter.post(
  '/:id/items/:itemId/photos',
  uploadRateLimiter,
  express.raw({ type: () => true, limit: '16mb' }),
  validate({ params: orderItemParams }),
  ordersController.uploadPhoto,
);
ordersRouter.delete(
  '/:id/photos/:photoId',
  validate({ params: orderPhotoParams }),
  ordersController.deletePhoto,
);

/** Mounted on the admin router (admin only) at /admin/orders. */
export const adminOrdersRouter = Router();
adminOrdersRouter.get('/', validate({ query: adminOrdersQuery }), ordersController.adminList);
adminOrdersRouter.get('/:id', validate({ params: orderParams }), ordersController.adminGet);
adminOrdersRouter.post(
  '/:id/refund',
  validate({ params: orderParams, body: refundBody }),
  ordersController.refund,
);

// Shipping an order (milestone 12c): marking it by hand, and its label and tracking.
adminOrdersRouter.post(
  '/:id/status',
  validate({ params: orderParams, body: markBody }),
  ordersController.mark,
);
adminOrdersRouter.post(
  '/:id/shipping/label-options',
  validate({ params: orderParams }),
  ordersController.labelOptions,
);
adminOrdersRouter.post(
  '/:id/shipping/label',
  validate({ params: orderParams, body: labelBody }),
  ordersController.buyLabel,
);
adminOrdersRouter.get(
  '/:id/shipping/label/file',
  validate({ params: orderParams }),
  ordersController.labelFile,
);
adminOrdersRouter.post(
  '/:id/shipping/label/void',
  validate({ params: orderParams }),
  ordersController.voidLabel,
);
adminOrdersRouter.post(
  '/:id/shipping/tracking/refresh',
  validate({ params: orderParams }),
  ordersController.refreshTracking,
);
