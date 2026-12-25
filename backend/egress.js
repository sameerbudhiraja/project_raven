import { apiLogger, errorClass } from './config/logger.js';
import express from 'express';
import { outbound } from './probes/network.js';
import { read } from './probes/read.js';
import { ApiError } from './utils/apiError.js';

const logger = apiLogger('info', 'egress');
const active = new Map();
const app = express();
app.disable('x-powered-by');
app.get('/livez', (_req, res) => {
  res.sendStatus(200);
});
app.post('/read', express.json({ limit: 4096, inflate: false }), async (req, res) => {
  const request = outbound.safeParse(req.body);
  if (!request.success) {
    res.sendStatus(422);
    return;
  }
  const host = new URL(request.data.url).hostname;
  const count = active.get(host) ?? 0;
  if (count >= 2) {
    res.sendStatus(429);
    return;
  }
  active.set(host, count + 1);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7400);
  res.once('close', () => controller.abort());
  try {
    const result = await read(request.data, controller.signal);
    res.set('Cache-Control', 'no-store').json(result);
  } catch (error) {
    if (res.destroyed) return;
    if (error instanceof ApiError) return res.sendStatus(422);
    logger.warn('Outbound request failed', {
      errorClass: errorClass(error),
    });
    res.sendStatus(502);
  } finally {
    clearTimeout(timeout);
    const remaining = active.get(host) - 1;
    if (remaining) active.set(host, remaining);
    else active.delete(host);
  }
});
app.listen(3080, '0.0.0.0');
