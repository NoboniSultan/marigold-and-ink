import * as quotesService from './quotes.service.js';
import { sendQueuedEmails } from '../../lib/sendQueuedEmails.ts';

export async function write(req, res) {
  const quote = await quotesService.writeQuote(req.validated.params.id, req.validated.body);
  res.status(201).json({ data: quote });
}

export async function get(req, res) {
  const quote = await quotesService.getQuote(req.validated.params.id, req.user);
  res.json({ data: quote });
}

export async function send(req, res) {
  const result = await quotesService.sendQuote(req.validated.params.id, req.user);
  await sendQueuedEmails(req); // "your quote is ready"
  res.json({ data: result });
}
