export const percent = (value) => (value === null ? '—' : (value * 100).toFixed(2) + '%');
export const latency = (value) =>
  value === null ? '—' : Math.round(value).toLocaleString() + ' ms';
export const dateTime = (value) =>
  new Date(value).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const reasons = {
  STATUS: 'Unexpected status',
  INVALID_JSON: 'Invalid JSON',
  MISSING_FIELD: 'Missing field',
  MISMATCH: 'Value mismatch',
  BODY_TOO_LARGE: 'Body too large',
  UNAVAILABLE: 'Unavailable',
  ENCODING: 'Unsupported encoding',
  MISSED: 'Missed check',
  LEASE_EXPIRED: 'Worker lease expired',
  UNSAFE_TARGET: 'Unsafe target',
  PASS: 'Passed',
};
export const reasonLabel = (reason) => reasons[reason] ?? reason;

export function monitorLabel(monitor) {
  const { serviceName, environment } = monitor.application;
  return serviceName + ' · ' + environment + ' · ' + monitor.url;
}
