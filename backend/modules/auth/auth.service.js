import { canManageApplications } from '../../../shared/schemas/auth.schema.js';
import { ApiError } from '../../utils/apiError.js';

export class AuthService {
  constructor(verify, provisionAccount) {
    this.verify = verify;
    this.provisionAccount = provisionAccount;
  }

  async authenticate(token) {
    const identity = await this.verify(token);
    if (!identity) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    const { id, role, disabledAt } = await this.provisionAccount(identity.subject);
    if (disabledAt) throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account is disabled.');
    return {
      principal: { id, role, emailVerified: identity.emailVerified },
      recent: identity.recent,
    };
  }
}

export function requireOwner(principal) {
  if (!canManageApplications(principal.role))
    throw new ApiError(403, 'FORBIDDEN', 'Only owners and admins can manage applications.');
  return principal.id;
}
