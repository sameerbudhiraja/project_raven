import { recordAudit } from '../../database/audit.repository.js';
import { findReceipt, saveReceipt } from '../../database/receipt.repository.js';
import { lockOwner } from '../auth/account.repository.js';
import {
  findApplication,
  listApplications,
  insertApplication,
  updatePreferences,
  eraseApplication,
} from './application.repository.js';
import { pageByCreation } from '../../utils/pagination.js';
import { requireOwner } from '../auth/auth.service.js';
import { hash, receiptExpiry, requireMatchingInput } from '../../utils/idempotency.js';
import { ApiError } from '../../utils/apiError.js';

function requireApp(app) {
  if (!app) throw new ApiError(404, 'NOT_FOUND', 'Application not found.');
  return app;
}

export class ApplicationService {
  constructor(db) {
    this.db = db;
  }

  async list(user, limit, after) {
    const rows = await listApplications(this.db, requireOwner(user), limit + 1, after);
    return pageByCreation(rows, limit, ({ id, serviceName, environment }) => ({
      id,
      serviceName,
      environment,
    }));
  }

  async get(user, appId) {
    return requireApp(await findApplication(this.db, { ownerId: requireOwner(user), appId }));
  }

  async create(user, input, key, requestId) {
    const ownerId = requireOwner(user);
    const scope = { ownerId, route: 'POST /api/v1/apps', key };
    const digest = hash(JSON.stringify([input.serviceName, input.environment]));
    return this.db.$transaction(async (tx) => {
      // Serialize registrations per owner so simultaneous retries see the committed receipt.
      await lockOwner(tx, ownerId);
      const now = new Date();
      const existing = await findReceipt(tx, scope, now);
      if (existing) {
        requireMatchingInput(existing, digest);
        if (!(await findApplication(tx, { ownerId, appId: existing.resultRef })))
          throw new ApiError(410, 'APP_DELETED', 'This application was deleted.');
        return {
          status: existing.status,
          body: { id: existing.resultRef, aiEnabled: false, emailEnabled: false },
        };
      }
      const body = await insertApplication(tx, ownerId, input);
      await saveReceipt(tx, {
        ...scope,
        digest,
        resultRef: body.id,
        status: 201,
        expiresAt: receiptExpiry(now.getTime()),
      });
      await recordAudit(tx, { ownerId, appId: body.id }, 'app.create', requestId);
      return { status: 201, body };
    });
  }

  async erase(user, appId, confirmation, recent, requestId) {
    const scope = { ownerId: requireOwner(user), appId };
    return this.db.$transaction(async (tx) => {
      await lockOwner(tx, scope.ownerId);
      requireApp(await findApplication(tx, scope));
      if (confirmation !== appId)
        throw new ApiError(409, 'CONFIRM_REQUIRED', 'Confirm the application ID.', 'X-Confirm-App');
      if (!recent)
        throw new ApiError(
          403,
          'RECENT_AUTH_REQUIRED',
          'Sign out and sign in again before deleting an application.',
        );
      await eraseApplication(tx, scope);
      await recordAudit(tx, scope, 'app.delete', requestId);
      return { id: appId, state: 'DELETING' };
    });
  }

  async updatePreferences(user, appId, input, requestId) {
    const scope = { ownerId: requireOwner(user), appId };
    return this.db.$transaction(async (tx) => {
      await lockOwner(tx, scope.ownerId);
      requireApp(await findApplication(tx, scope));
      if (input.emailEnabled && !user.emailVerified)
        throw new ApiError(
          409,
          'EMAIL_UNVERIFIED',
          'Verify your primary email before enabling this preference.',
          'emailEnabled',
        );
      const receipt = await updatePreferences(tx, scope, input);
      await recordAudit(tx, scope, 'app.preferences', requestId);
      return receipt;
    });
  }
}
