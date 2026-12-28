import { recordAudit } from '../../database/audit.repository.js';
import { findReceipt, saveReceipt } from '../../database/receipt.repository.js';
import { lockOwner } from '../auth/account.repository.js';
import { requireOwner } from '../auth/auth.service.js';
import { receiptExpiry, requireMatchingInput } from '../../utils/idempotency.js';
import { ApiError } from '../../utils/apiError.js';
import { lockMonitor } from './monitor.repository.js';

const auditActions = {
  challenges: 'monitor.challenge',
  verify: 'monitor.verify',
  check: 'monitor.check',
};

export function getReceiptKey(request, action) {
  return {
    ownerId: requireOwner(request.user),
    route: 'POST /api/v1/monitors/' + request.id + '/' + action,
    key: request.key,
  };
}
export function requireLive(row) {
  if (row.state === 'ARCHIVED')
    throw new ApiError(409, 'INVALID_STATE', 'Archived monitors cannot be verified or checked.');
}
export async function saveResult(tx, request, action, digest, row, response) {
  const key = getReceiptKey(request, action);
  await saveReceipt(tx, {
    ...key,
    digest,
    response,
    status: action === 'challenges' ? 201 : 200,
    resultRef: row.appId,
    monitorId: row.id,
    expiresAt: receiptExpiry(),
  });
  await recordAudit(
    tx,
    { ownerId: key.ownerId, appId: row.appId },
    auditActions[action],
    request.requestId,
    row.id,
  );
}

export async function loadMonitorAndReceipt(tx, request, action, digest) {
  const key = getReceiptKey(request, action);
  const role = await lockOwner(tx, key.ownerId);
  const row = await lockMonitor(tx, key.ownerId, request.id);
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Monitor not found.');
  const prior = await findReceipt(tx, key, new Date());
  if (prior) requireMatchingInput(prior, digest);
  return { row, role, prior: prior?.response };
}
