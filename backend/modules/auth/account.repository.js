import { ApiError } from '../../utils/apiError.js';
import { requireOwner } from './auth.service.js';

export async function provisionAccount(db, clerkSubject) {
  const select = { id: true, role: true, disabledAt: true };
  const where = { clerkSubject };
  const existing = await db.account.findUnique({ where, select });
  return existing ?? db.account.upsert({ where, select, create: where, update: where });
}

// Re-read privileges under the account lock, including after external I/O.
export async function lockOwner(tx, ownerId) {
  const [owner] =
    await tx.$queryRaw`SELECT id, role, "disabledAt" FROM "Account" WHERE id = ${ownerId} FOR UPDATE`;
  if (!owner || owner.disabledAt)
    throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account is disabled.');
  requireOwner(owner);
  return owner.role;
}
