import { createClerkClient } from '@clerk/backend';
import {
  TokenVerificationErrorReason as reason,
  isClerkAPIResponseError,
} from '@clerk/backend/errors';
import { minuteMs } from '../../utils/time.js';
import { ApiError } from '../../utils/apiError.js';

// A refreshed session token cannot reset the age of the first factor.
function hasRecentAuthentication(claims) {
  const ageMinutes = claims.fva?.[0];
  const elapsedMs = Date.now() - claims.iat * 1000;
  return (
    Number.isInteger(ageMinutes) &&
    ageMinutes >= 0 &&
    elapsedMs >= 0 &&
    ageMinutes * minuteMs + elapsedMs < 10 * minuteMs
  );
}

export function clerkSession(options, resolveEmail) {
  const { origin, issuer, audience, ...keys } = options;
  const clerk = createClerkClient({ ...keys, telemetry: { disabled: true } });
  async function isPrimaryEmailVerified(subject) {
    try {
      const user = await clerk.users.getUser(subject);
      if (user.banned || user.locked)
        throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account is disabled.');
      return user.primaryEmailAddress?.verification?.status === 'verified';
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (isClerkAPIResponseError(error) && error.status === 404)
        throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.', undefined, {
          cause: error,
        });
      throw new ApiError(503, 'UNAVAILABLE', 'Identity provider unavailable.', undefined, {
        cause: error,
      });
    }
  }
  return async (token) => {
    // Forward only the bearer credential. Cookies and client-provided host headers have no authority.
    const request = new Request(origin, { headers: { Authorization: 'Bearer ' + token } });
    const state = await clerk.authenticateRequest(request, {
      acceptsToken: 'session_token',
      issuer,
      audience,
      authorizedParties: [origin],
      clockSkewInMs: 0,
    });
    if (!state.isAuthenticated) {
      if (
        [reason.RemoteJWKFailedToLoad, reason.RemoteJWKInvalid, reason.InvalidSecretKey].includes(
          state.reason,
        )
      ) {
        throw new ApiError(503, 'UNAVAILABLE', 'Identity provider unavailable.');
      }
      return null;
    }
    const claims = state.toAuth().sessionClaims;
    if (
      !claims ||
      claims.iss !== issuer ||
      claims.azp !== origin ||
      !claims.sid ||
      !claims.sub ||
      claims.sub.length > 255 ||
      claims.sts === 'pending' ||
      !Number.isFinite(claims.exp) ||
      claims.exp * 1000 <= Date.now()
    )
      return null;
    return {
      recent: hasRecentAuthentication(claims),
      subject: claims.sub,
      emailVerified: await (resolveEmail ?? isPrimaryEmailVerified)(claims.sub),
    };
  };
}
