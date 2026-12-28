import { ApiError } from '../../utils/apiError.js';
import { minuteMs } from '../../utils/time.js';
import { requireMatchingInput } from '../../utils/idempotency.js';
import { getReceiptKey } from './monitorActions.js';

const verificationWindowMs = 15 * minuteMs;
const maxAttemptsPerWindow = 5;
const maxChecksPerHost = 2;
const cleanupThreshold = 500;

export class HostLimits {
  budgets = new Map();
  running = new Map();
  pending = new Map();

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
}
