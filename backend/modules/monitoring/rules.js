import { createHash } from 'node:crypto';

export const maxAttempts = 3;
export const maxJobAgeMs = 75_000;
export const checkRetentionDays = 7;
export const historyRetentionDays = 90;

export const latencyBoundsMs = [50, 100, 200, 400, 800, 1500, 3000, 5000, 10000, 15000];

// Decides when monitor should perform its first check. distrbute the checks in the interval of time.
export function firstDue(id, intervalSec, now = new Date()) {
  const offset = createHash('sha256').update(id).digest().readUInt32BE(0) % intervalSec;
  return new Date(now.getTime() + (offset + 1) * 1000);
}

// check for the website relaibility
export function ratios({ pass, fail, unknown }) {
  const known = pass + fail;
  return {
    uptime: known ? pass / known : null,
    coverage: known + unknown ? known / (known + unknown) : null,
  };
}

// UP <-> SUSPECT <-> DOWN (Tansition calculation).
export function transition(row, outcome, at) {
  const state = {
    health: row.health,
    coverage: outcome === 'UNKNOWN' ? 'UNKNOWN' : 'KNOWN',
    candidateAt: null,
    recoveryAt: null,
  };
  if (outcome === 'FAIL') {
    const isDown = Boolean(row.incidentId || row.candidateAt);
    state.health = isDown ? 'DOWN' : 'SUSPECT';
    if (!isDown) state.candidateAt = at;
    const shouldOpen = !row.incidentId && Boolean(row.candidateAt);
    return { state, event: shouldOpen ? 'OPENED' : null };
  }

  if (outcome !== 'PASS') return { state, event: null };
  if (row.incidentId && !row.recoveryAt) {
    state.recoveryAt = at;
    return { state, event: null };
  }

  state.health = 'UP';
  return { state, event: row.incidentId ? 'RESOLVED' : null };
}

export function hasProof(row, now = new Date()) {
  return (
    row.state !== 'ARCHIVED' &&
    row.verifiedHost === new URL(row.url).hostname &&
    !!row.proofUntil &&
    row.proofUntil > now
  );
}

// A role exemption never creates proof that could survive demotion.
export function canRunChecks(row, role, now = new Date()) {
  if (row.state === 'ARCHIVED') return false;
  return role === 'admin' || (role === 'owner' && hasProof(row, now));
}
