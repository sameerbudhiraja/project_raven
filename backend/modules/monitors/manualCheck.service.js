import { assertion, observation } from '../../../shared/schemas/monitor.schema.js';
import { checkEndpoint } from '../monitoring/probe.js';
import { canRunChecks } from '../monitoring/rules.js';
import { hash } from '../../utils/idempotency.js';
import { ApiError } from '../../utils/apiError.js';
import { loadMonitorAndReceipt, requireLive, saveResult } from './monitorActions.js';

function requireCheckableMonitor(row, version, role) {
  requireLive(row);
  if (!canRunChecks(row, role))
    throw new ApiError(409, 'PROOF_REQUIRED', 'Verify the host before running a check.');
  if (row.version !== version)
    throw new ApiError(412, 'VERSION_CONFLICT', 'The monitor changed. Refresh and try again.');
}

export class ManualCheckService {
  constructor(db, network, limits) {
    this.db = db;
    this.network = network;
    this.limits = limits;
  }

  check(request, version) {
    const digest = hash(String(version));
    return this.limits.runOnce(request, 'check', digest, () =>
      this.checkVersion(request, version, digest),
    );
  }

  async checkVersion(request, version, digest) {
    const start = await this.db.$transaction((tx) =>
      loadMonitorAndReceipt(tx, request, 'check', digest),
    );
    if (start.prior) return start.prior;
    requireCheckableMonitor(start.row, version, start.role);
    const { url, expectedStatus } = start.row;
    const rule = start.row.assertion === null ? undefined : assertion.parse(start.row.assertion);
    const startedAtMs = performance.now();
    const result = await this.limits.runForHost(new URL(url).hostname, 'check', async () => {
      try {
        return await checkEndpoint(this.network, url, { expectedStatus, assertion: rule });
      } catch (error) {
        if (error instanceof ApiError) throw error;
        return { status: null, reason: 'UNAVAILABLE', outcome: 'UNKNOWN' };
      }
    });
    const output = observation.parse({
      ...result,
      durationMs: Math.round(performance.now() - startedAtMs),
    });
    return this.db.$transaction(async (tx) => {
      const { row, role, prior } = await loadMonitorAndReceipt(tx, request, 'check', digest);
      if (prior) return prior;
      requireCheckableMonitor(row, version, role);
      await saveResult(tx, request, 'check', digest, row, output);
      return output;
    });
  }
}
