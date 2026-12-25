import { Router } from 'express';
import { noBody, noQuery } from '../middleware/validation.js';
import { ApiError } from '../utils/apiError.js';

export function healthRoutes(db) {
  const router = Router({ caseSensitive: true, strict: true });

  router.get('/livez', noQuery, noBody, (_req, res) => {
    res.json({ live: true });
  });

  router.get('/readyz', noQuery, noBody, async (_req, res) => {
    try {
      await db.ready();
    } catch (error) {
      throw new ApiError(
        503,
        'DEPENDENCY_UNAVAILABLE',
        'Database or schema unavailable.',
        undefined,
        { cause: error },
      );
    }
    res.json({ ready: true });
  });

  return router;
}
