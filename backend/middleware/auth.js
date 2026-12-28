import { requireOwner } from '../modules/auth/auth.service.js';
import { ApiError } from '../utils/apiError.js';

export function authenticate(auth, origin) {
  return async (req, res, next) => {
    const token = /^Bearer ([^\s,]+)$/i.exec(req.get('authorization') ?? '')?.[1];
    if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    if (req.get('origin') && req.get('origin') !== origin)
      throw new ApiError(403, 'FORBIDDEN', 'Origin is not allowed.');
    const session = await auth.authenticate(token);
    res.locals.principal = session.principal;
    res.locals.recent = session.recent;
    next();
  };
}

export const ownerOnly = (_req, res, next) => {
  requireOwner(res.locals.principal);
  next();
};
