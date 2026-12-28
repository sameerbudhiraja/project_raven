import { randomBytes, timingSafeEqual } from 'node:crypto';
import { minuteMs } from '../../utils/time.js';
import { replaceChallenge, findPendingChallenge, consumeChallenge } from './monitor.repository.js';
import { hash } from '../../utils/idempotency.js';
import { ApiError } from '../../utils/apiError.js';
import { loadMonitorAndReceipt, requireLive, saveResult } from './monitorActions.js';

const challengeLifetimeMs = 15 * minuteMs;

function challengeLocation(host, method) {
  if (method === 'dns') return '_raven.' + host;
  return 'https://' + host + '/.well-known/raven-verification';
}

function expiredChallengeError() {
  return new ApiError(
    410,
    'PROOF_EXPIRED',
    'This challenge has expired or was replaced. Create another one.',
  );
}
export class VerificationService {
  constructor(db, network, limits) {
    this.db = db;
    this.network = network;
    this.limits = limits;
  }

  issue(request, method) {
    const digest = hash(method);
    return this.db.$transaction(async (tx) => {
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
      this.limits.countAttempt(host, 'challenges');
      const value = 'raven-' + randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + challengeLifetimeMs);
      const { id } = await replaceChallenge(tx, {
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
    return this.limits.runOnce(request, 'verify', digest, () =>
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
    const start = await this.db.$transaction(async (tx) => {
      const { row, prior } = await loadMonitorAndReceipt(tx, request, 'verify', digest);
      if (prior) return { prior };
      requireLive(row);
      const challenge = await findPendingChallenge(tx, row.id);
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
    const values = await this.limits.runForHost(host, 'verify', () => this.readProof(host, method));
    const expected = Buffer.from(start.challenge.digest, 'hex');
    if (!values.some((value) => timingSafeEqual(expected, Buffer.from(hash(value), 'hex'))))
      throw new ApiError(
        409,
        'PROOF_PENDING',
        'The published value does not match yet. Check it and retry.',
      );
    return this.db.$transaction(async (tx) => {
      const { row, prior } = await loadMonitorAndReceipt(tx, request, 'verify', digest);
      if (prior) return prior;
      const challenge = await findPendingChallenge(tx, row.id);
      const now = new Date();
      if (
        !challenge ||
        challenge.id !== challengeId ||
        challenge.expiresAt <= now ||
        row.url !== start.row.url
      )
        throw expiredChallengeError();
      const updated = await consumeChallenge(tx, challengeId, row.id, host, now);
      const result = { verified: true, version: updated.version };
      await saveResult(tx, request, 'verify', digest, row, result);
      return result;
    });
  }
}
