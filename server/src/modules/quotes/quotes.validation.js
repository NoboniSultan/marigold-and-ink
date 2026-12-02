import { z } from 'zod';

export const quoteParams = z.object({
  id: z.coerce.number().int().positive(),
});

export const writeQuoteBody = z
  .object({
    // Integer cents only: 12500 means $125.00. Capped to keep typos (an extra zero or two)
    // from producing an absurd quote.
    amountCents: z.number().int().min(1, 'must be more than $0').max(10_000_000),
    // A label for the owner, e.g. "A3 ink portrait, two subjects". The client's page shows
    // only the total (the label is in their data download).
    description: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((text) => text || undefined),
  })
  .strict();
