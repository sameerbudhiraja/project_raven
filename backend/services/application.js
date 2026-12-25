import { pageByCreation } from '../utils/pagination.js';
import { requireOwner } from './auth.js';
import { hash, receiptExpiry, requireMatchingInput } from './idempotency.js';
import { ApiError } from '../utils/apiError.js';

function requireApp(app) {
  if (!app) throw new ApiError(404, 'NOT_FOUND', 'Application not found.');
  return app;
}

export class ApplicationService {
  constructor(applications) {
    this.applications = applications;
  }

  async list(user, limit, after) {
    const rows = await this.applications.list(requireOwner(user), limit + 1, after);
    return pageByCreation(rows, limit, ({ id, serviceName, environment }) => ({
      id,
      serviceName,
      environment,
    }));
  }

  async get(user, appId) {
    return requireApp(await this.applications.find({ ownerId: requireOwner(user), appId }));
  }

  async create(user, input, key, requestId) {
    const ownerId = requireOwner(user);
    const scope = { ownerId, route: 'POST /api/v1/apps', key };
    const digest = hash(JSON.stringify([input.serviceName, input.environment]));
    return this.applications.transaction(async (tx) => {
      // Serialize registrations per owner so simultaneous retries see the committed receipt.
      await tx.lockOwner(ownerId);
      const now = new Date();
      const existing = await tx.replay(scope, now);
      if (existing) {
        requireMatchingInput(existing, digest);
        if (!(await tx.find({ ownerId, appId: existing.resultRef })))
          throw new ApiError(410, 'APP_DELETED', 'This application was deleted.');
        return {
          status: existing.status,
          body: { id: existing.resultRef, aiEnabled: false, emailEnabled: false },
        };
      }
      const body = await tx.insert(ownerId, input);
      await tx.remember({
        ...scope,
        digest,
        resultRef: body.id,
        status: 201,
        expiresAt: receiptExpiry(now.getTime()),
      });
      await tx.audit({ ownerId, appId: body.id }, 'app.create', requestId);
      return { status: 201, body };
    });
  }

  async erase(user, appId, confirmation, recent, requestId) {
    const scope = { ownerId: requireOwner(user), appId };
    return this.applications.transaction(async (tx) => {
      await tx.lockOwner(scope.ownerId);
      requireApp(await tx.find(scope));
      if (confirmation !== appId)
        throw new ApiError(409, 'CONFIRM_REQUIRED', 'Confirm the application ID.', 'X-Confirm-App');
      if (!recent)
        throw new ApiError(
          403,
          'RECENT_AUTH_REQUIRED',
          'Sign out and sign in again before deleting an application.',
        );
      await tx.erase(scope);
      await tx.audit(scope, 'app.delete', requestId);
      return { id: appId, state: 'DELETING' };
    });
  }

  async updatePreferences(user, appId, input, requestId) {
    const scope = { ownerId: requireOwner(user), appId };
    return this.applications.transaction(async (tx) => {
      await tx.lockOwner(scope.ownerId);
      requireApp(await tx.find(scope));
      if (input.emailEnabled && !user.emailVerified)
        throw new ApiError(
          409,
          'EMAIL_UNVERIFIED',
          'Verify your primary email before enabling this preference.',
          'emailEnabled',
        );
      const receipt = await tx.update(scope, input);
      await tx.audit(scope, 'app.preferences', requestId);
      return receipt;
    });
  }
}
