import { recordAudit } from '../../database/audit.repository.js';
import { findReceipt, saveReceipt } from '../../database/receipt.repository.js';
import { lockOwner } from '../auth/account.repository.js';
import {
  findMonitor,
  listMonitors,
  lockMonitor,
  findParentApplication,
  countLiveMonitors,
  insertMonitor,
  activateMonitor,
  updateMonitor,
} from './monitor.repository.js';
import { pageByCreation } from '../../utils/pagination.js';
import { canRunChecks, hasProof } from '../monitoring/rules.js';
import { monitor } from '../../../shared/schemas/monitor.schema.js';
import { hash, receiptExpiry, requireMatchingInput } from '../../utils/idempotency.js';
import { ApiError } from '../../utils/apiError.js';
import { requireOwner } from '../auth/auth.service.js';

const maxLiveMonitors = 10;

function formatMonitor(row) {
  const { id, url, intervalSec, expectedStatus, assertion, state, version } = row;
  return monitor.parse({
    id,
    url,
    intervalSec,
    expectedStatus,
    assertion,
    state,
    version,
    verified: hasProof(row),
    proofUntil: row.proofUntil?.toISOString() ?? null,
    health: row.health,
    coverage: row.coverage,
    incidentId: row.incidentId,
    nextDueAt: row.nextDueAt?.toISOString() ?? null,
    recovering: !!row.recoveryAt,
  });
}

function monitorNotFound() {
  return new ApiError(404, 'NOT_FOUND', 'Monitor not found.');
}

export class MonitorService {
  constructor(db, network, capacity = 300) {
    this.db = db;
    this.network = network;
    this.capacity = capacity;
  }

  async get(user, id) {
    const row = await findMonitor(this.db, requireOwner(user), id);
    if (!row) throw monitorNotFound();
    return formatMonitor(row);
  }

  async list(user, appId, state, limit, after) {
    const app = await listMonitors(
      this.db,
      { ownerId: requireOwner(user), appId },
      state,
      limit + 1,
      after,
    );
    if (!app) throw new ApiError(404, 'NOT_FOUND', 'Application not found.');
    return pageByCreation(app.monitors, limit, formatMonitor);
  }

  async create(user, appId, input, key, requestId) {
    const ownerId = requireOwner(user);
    const scope = { ownerId, appId };
    const receipt = { ownerId, route: 'POST /api/v1/apps/' + appId + '/monitors', key };
    // The shared strict schema emits fields in contract order.
    const digest = hash(JSON.stringify(input));
    return this.db.$transaction(async (tx) => {
      const role = await lockOwner(tx, ownerId);
      if (!(await findParentApplication(tx, scope)))
        throw new ApiError(404, 'NOT_FOUND', 'Application not found.');
      const now = new Date();
      const existing = await findReceipt(tx, receipt, now);
      if (existing) {
        requireMatchingInput(existing, digest);
        if (!existing.monitorId) throw new Error('Missing monitor receipt');
        return { id: existing.monitorId, state: 'DRAFT', version: 1 };
      }
      if (role !== 'admin' && (await countLiveMonitors(tx, ownerId)) >= maxLiveMonitors)
        throw new ApiError(
          409,
          'MONITOR_LIMIT',
          'You have 10 monitors across your applications. Archive one to make room.',
        );
      const { id } = await insertMonitor(tx, appId, input);
      await saveReceipt(tx, {
        ...receipt,
        digest,
        resultRef: appId,
        monitorId: id,
        status: 201,
        expiresAt: receiptExpiry(now.getTime()),
      });
      await recordAudit(tx, scope, 'monitor.create', requestId, id);
      return { id, state: 'DRAFT', version: 1 };
    });
  }

  async activate(user, id, version, key, requestId) {
    const ownerId = requireOwner(user);
    const scope = { ownerId, route: 'POST /api/v1/monitors/' + id + '/activate', key };
    const digest = hash(String(version));
    // Recheck ownership, version and proof after DNS validation outside the transaction.
    const activateIfValid = (shouldCommit) =>
      this.db.$transaction(async (tx) => {
        const role = await lockOwner(tx, ownerId);
        const row = await lockMonitor(tx, ownerId, id);
        if (!row) throw monitorNotFound();
        const prior = await findReceipt(tx, scope, new Date());
        if (prior) {
          requireMatchingInput(prior, digest);
          return { body: prior.response };
        }
        if (row.version !== version)
          throw new ApiError(
            412,
            'VERSION_CONFLICT',
            'The monitor changed. Refresh and try again.',
          );
        if (row.state !== 'DRAFT' && row.state !== 'PAUSED')
          throw new ApiError(409, 'INVALID_STATE', 'Select a draft or paused monitor.');
        if (!canRunChecks(row, role))
          throw new ApiError(409, 'PROOF_REQUIRED', 'Verify the host before scheduling checks.');
        if (!shouldCommit) return { url: row.url };
        const updated = await activateMonitor(tx, row, role, this.capacity);
        if (!updated) throw new ApiError(409, 'CAPACITY', 'All monitoring slots are in use.');
        const body = {
          state: updated.state,
          version: updated.version,
          nextDueAt: updated.nextDueAt.toISOString(),
        };
        await saveReceipt(tx, {
          ...scope,
          monitorId: id,
          resultRef: row.appId,
          digest,
          response: body,
          status: 200,
          expiresAt: receiptExpiry(),
        });
        await recordAudit(tx, { ownerId, appId: row.appId }, 'monitor.activate', requestId, id);
        return { body };
      });
    const start = await activateIfValid(false);
    if (!start.url) return start.body;
    try {
      await this.network.validate(start.url);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(
        503,
        'UNAVAILABLE',
        'Could not validate the host. Try again later.',
        undefined,
        { cause: error },
      );
    }
    return (await activateIfValid(true)).body;
  }

  async change(user, id, version, changes, requestId) {
    const ownerId = requireOwner(user);
    return this.db.$transaction(async (tx) => {
      // Use the same lock as creation so archive releases quota atomically.
      const role = await lockOwner(tx, ownerId);
      const row = await lockMonitor(tx, ownerId, id);
      if (!row) throw monitorNotFound();
      if (row.version !== version)
        throw new ApiError(
          412,
          'VERSION_CONFLICT',
          'This monitor has changed. Reopen it to see the latest version.',
        );
      if (row.state === 'ARCHIVED' || (changes === 'pause' && row.state !== 'ACTIVE'))
        throw new ApiError(
          409,
          'INVALID_STATE',
          'This monitor cannot be changed in its current state.',
        );
      if (row.incidentId && changes !== 'pause')
        throw new ApiError(
          409,
          'OPEN_INCIDENT',
          'Resolve the open incident before editing or archiving this monitor.',
        );
      const isEdit = typeof changes === 'object';
      const hasNewUrl = isEdit && changes.url !== undefined && changes.url !== row.url;
      const shouldResetProof = changes === 'archive' || hasNewUrl;
      const shouldSchedule = isEdit && row.state === 'ACTIVE' && !shouldResetProof;
      if (shouldSchedule && !canRunChecks(row, role))
        throw new ApiError(409, 'PROOF_REQUIRED', 'Renew ownership verification first.');

      const scope = { ownerId, appId: row.appId };
      const updated = await updateMonitor(tx, scope, {
        id,
        version,
        changes,
        shouldResetProof,
        shouldSchedule,
        intervalSec: changes.intervalSec ?? row.intervalSec,
      });
      const action = isEdit ? 'monitor.update' : 'monitor.' + changes;
      await recordAudit(tx, scope, action, requestId, id);
      return formatMonitor(updated);
    });
  }
}
