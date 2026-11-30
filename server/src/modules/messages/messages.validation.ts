import { z } from 'zod';
import { paginationQuery } from '../../lib/pagination.js';
import { MESSAGE_MAX_LENGTH } from './messages.rules.ts';

export const commissionParams = z.object({ id: z.coerce.number().int().positive() });

export const listMessagesQuery = paginationQuery;

export const newMessageBody = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Write a message')
    .max(MESSAGE_MAX_LENGTH, `A message can be up to ${MESSAGE_MAX_LENGTH} characters`),
});
