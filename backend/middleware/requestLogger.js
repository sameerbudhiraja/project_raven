import { randomUUID } from 'node:crypto';

export function requestLogger(logger) {
  return (req, res, next) => {
    const requestId = randomUUID();
    const start = performance.now();
    res.locals.requestId = requestId;
    res.set({ 'X-Request-Id': requestId, 'Cache-Control': 'no-store' });
    res.on('finish', () =>
      logger.info('request', {
        requestId,
        method: req.method,
        status: res.statusCode,
        durationMs: Math.round(performance.now() - start),
      }),
    );
    next();
  };
}
