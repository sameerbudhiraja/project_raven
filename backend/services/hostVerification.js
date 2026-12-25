import { randomBytes, timingSafeEqual } from 'node:crypto';
import { assertion, observation } from '../../api-schemas.js';
import { checkEndpoint } from '../monitoring/probe.js';
import { minuteMs } from '../utils/time.js';
import { hash, receiptExpiry, requireMatchingInput } from './idempotency.js';
import { ApiError } from '../utils/apiError.js';
import { requireOwner } from './auth.js';
import { hasProof } from '../monitoring/rules.js';

const challengeLifetimeMs = 15 * minuteMs;
const verificationWindowMs = 15 * minuteMs;
const maxAttemptsPerWindow = 5;
const maxChecksPerHost = 2;
const cleanupThreshold = 500;
const auditActions = {
  challenges: 'monitor.challenge',
  verify: 'monitor.verify',
  check: 'monitor.check',
};

function challengeLocation(host, method) {
  if (method === 'dns') return '_raven.' + host;
  return 'https://' + host + '/.well-known/raven-verification';
}

function getReceiptKey(request, action) {
  return {
    ownerId: requireOwner(request.user),
    route: 'POST /api/v1/monitors/' + request.id + '/' + action,
    key: request.key,
  };
}
function expiredChallengeError() {
  return new ApiError(
    410,
    'PROOF_EXPIRED',
    'This challenge has expired or was replaced. Create another one.',
  );
}
function requireLive(row) {
  if (row.state === 'ARCHIVED')
    throw new ApiError(409, 'INVALID_STATE', 'Archived monitors cannot be verified or checked.');
}
function requireCheckableMonitor(row, version) {
  requireLive(row);
  if (!hasProof(row))
    throw new ApiError(409, 'PROOF_REQUIRED', 'Verify the host before running a check.');
  if (row.version !== version)
    throw new ApiError(412, 'VERSION_CONFLICT', 'The monitor changed. Refresh and try again.');
}

async function saveResult(tx, request, action, digest, row, response) {
  const key = getReceiptKey(request, action);
  await tx.remember({
    ...key,
    digest,
    response,
    status: action === 'challenges' ? 201 : 200,
    resultRef: row.appId,
    monitorId: row.id,
    expiresAt: receiptExpiry(),
  });
  await tx.audit(
    { ownerId: key.ownerId, appId: row.appId },
    row.id,
    auditActions[action],
    request.requestId,
  );
}

async function loadMonitorAndReceipt(tx, request, action, digest) {
  const key = getReceiptKey(request, action);
  await tx.lockOwner(key.ownerId);
  const row = await tx.find(key.ownerId, request.id);
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Monitor not found.');
  const prior = await tx.replay(key, new Date());
  if (prior) requireMatchingInput(prior, digest);
  return { row, prior: prior?.response };
}

export class ProofService {
  budgets = new Map();
  running = new Map();
  pending = new Map();
  constructor(monitors, network) {
    this.monitors = monitors;
    this.network = network;
  }

  countAttempt(host, action) {
    const now = Date.now();
    const windowMs = action === 'check' ? minuteMs : verificationWindowMs;
    const cutoffMs = now - windowMs;
    const key = action + ':' + host;
    const times = (this.budgets.get(key) ?? []).filter((time) => time > cutoffMs);
    if (times.length >= maxAttemptsPerWindow)
      throw new ApiError(429, 'RATE_LIMITED', 'Too many attempts for this host. Try again later.');
    times.push(now);
    this.budgets.set(key, times);
    if (this.budgets.size <= cleanupThreshold) return;
    for (const [hostKey, attempts] of this.budgets) {
      if (attempts.at(-1) <= now - verificationWindowMs) this.budgets.delete(hostKey);
    }
  }

  // Hold the key through the final transaction so overlapping retries can't
  // start a second outbound request while the first receipt is being committed.
  async runOnce(request, action, digest, work) {
    const key = JSON.stringify(getReceiptKey(request, action));
    const pending = this.pending.get(key);
    if (pending) {
      requireMatchingInput(pending, digest);
      return pending.result;
    }
    const result = work();
    this.pending.set(key, { digest, result });
    try {
      return await result;
    } finally {
      this.pending.delete(key);
    }
  }

  async runForHost(host, action, work) {
    const count = this.running.get(host) ?? 0;
    if (count >= maxChecksPerHost)
      throw new ApiError(409, 'IN_PROGRESS', 'Two checks are already running for this host.');
    this.countAttempt(host, action);
    this.running.set(host, count + 1);
    try {
      return await work();
    } finally {
      const left = this.running.get(host) - 1;
      if (left) this.running.set(host, left);
      else this.running.delete(host);
    }
  }

  issue(request, method) {
    const digest = hash(method);
    return this.monitors.transaction(async (tx) => {
      const { row, prior } = await loadMonitorAndReceipt(tx, request, 'challenges', digest);
      if (prior) return prior;
      requireLive(row);
      const host = new URL(row.url).hostname;
      if (method === 'dns' && host.length > 246)
        throw new ApiError(
          422,
          'INVALID_INPUT',
          'This hostname is too long for DNS proof. Use HTTPS.',
        );
      this.countAttempt(host, 'challenges');
      const value = 'raven-' + randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + challengeLifetimeMs);
      const { id } = await tx.issue({
        appId: row.appId,
        monitorId: row.id,
        host,
        method,
        digest: hash(value),
        expiresAt,
      });
      const result = {
        id,
        location: challengeLocation(host, method),
        expiresAt: expiresAt.toISOString(),
      };
      await saveResult(tx, request, 'challenges', digest, row, result);
      return { ...result, value };
    });
  }

  verify(request, challengeId) {
    const digest = hash(challengeId);
    return this.runOnce(request, 'verify', digest, () =>
      this.verifyChallenge(request, challengeId, digest),
    );
  }

  async readProof(host, method) {
    try {
      const location = challengeLocation(host, method);
      if (method === 'dns') return await this.network.txt(location);
      const response = await this.network.get(location, 1024);
      if (response.status !== 200 || response.error) return [];
      return [response.body.trim()];
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(
        503,
        'UNAVAILABLE',
        'Verification is unavailable. Try again later.',
        undefined,
        { cause: error },
      );
    }
  }

  async verifyChallenge(request, challengeId, digest) {
    const start = await this.monitors.transaction(async (tx) => {
      const { row, prior } = await loadMonitorAndReceipt(tx, request, 'verify', digest);
      if (prior) return { prior };
      requireLive(row);
      const challenge = await tx.pending(row.id);
      if (
        !challenge ||
        challenge.id !== challengeId ||
        challenge.expiresAt.getTime() <= Date.now() ||
        challenge.host !== new URL(row.url).hostname
      )
        throw expiredChallengeError();
      return { challenge, row };
    });
    if (!start.challenge) return start.prior;
    const { host, method } = start.challenge;
    const values = await this.runForHost(host, 'verify', () => this.readProof(host, method));
    const expected = Buffer.from(start.challenge.digest, 'hex');
    if (!values.some((value) => timingSafeEqual(expected, Buffer.from(hash(value), 'hex'))))
      throw new ApiError(
        409,
        'PROOF_PENDING',
        'The published value does not match yet. Check it and retry.',
      );
    return this.monitors.transaction(async (tx) => {
      const { row, prior } = await loadMonitorAndReceipt(tx, request, 'verify', digest);
      if (prior) return prior;
      const challenge = await tx.pending(row.id);
      const now = new Date();
      if (
        !challenge ||
        challenge.id !== challengeId ||
        challenge.expiresAt <= now ||
        row.url !== start.row.url
      )
        throw expiredChallengeError();
      const updated = await tx.consume(challengeId, row.id, host, now);
      const result = { verified: true, version: updated.version };
      await saveResult(tx, request, 'verify', digest, row, result);
      return result;
    });
  }

  check(request, version) {
    const digest = hash(String(version));
    return this.runOnce(request, 'check', digest, () =>
      this.checkVersion(request, version, digest),
    );
  }

  async checkVersion(request, version, digest) {
    const start = await this.monitors.transaction((tx) =>
      loadMonitorAndReceipt(tx, request, 'check', digest),
    );
    if (start.prior) return start.prior;
    requireCheckableMonitor(start.row, version);
    const { url, expectedStatus } = start.row;
    const rule = start.row.assertion === null ? undefined : assertion.parse(start.row.assertion);
    const startedAtMs = performance.now();
    const result = await this.runForHost(new URL(url).hostname, 'check', async () => {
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
    return this.monitors.transaction(async (tx) => {
      const { row, prior } = await loadMonitorAndReceipt(tx, request, 'check', digest);
      if (prior) return prior;
      requireCheckableMonitor(row, version);
      await saveResult(tx, request, 'check', digest, row, output);
      return output;
    });
  }
}
