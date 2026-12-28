import { createHash } from 'node:crypto';
import { ApiError } from './apiError.js';
import { dayMs } from './time.js';

export function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function receiptExpiry(nowMs = Date.now()) {
  return new Date(nowMs + dayMs);
}

export function requireMatchingInput(receipt, digest) {
  if (receipt.digest !== digest)
    throw new ApiError(409, 'KEY_REUSED', 'This key was used with different input.');
}
