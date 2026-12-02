import { Router } from 'express';
import * as quotesController from './quotes.controller.js';
import { quoteParams, writeQuoteBody } from './quotes.validation.js';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

// Mounted at /commissions/:id/quote. mergeParams exposes the parent's :id here.
export const quotesRouter = Router({ mergeParams: true });

quotesRouter.use(requireAuth);

quotesRouter.get('/', validate({ params: quoteParams }), quotesController.get);
// The owner writes the price (milestone 14c); a new draft replaces the previous one.
quotesRouter.post(
  '/',
  requireRole('admin'),
  validate({ params: quoteParams, body: writeQuoteBody }),
  quotesController.write,
);
quotesRouter.post(
  '/send',
  requireRole('admin'),
  validate({ params: quoteParams }),
  quotesController.send,
);
