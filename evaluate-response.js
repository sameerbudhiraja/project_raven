// Evaluate a completed response only. A future transport must also enforce
// the byte limit while reading the stream, before allocating a full body.
export function evaluateResponse({ expectedStatus, assertion }, status, body) {
  if (status !== expectedStatus) return 'STATUS';
  return assertion ? evaluateField(assertion, body) : 'PASS';
}

export function evaluateField(assertion, body) {
  if (new TextEncoder().encode(body).byteLength > 64 * 1024) return 'BODY_TOO_LARGE';
  let value;
  try {
    value = JSON.parse(body);
  } catch {
    return 'INVALID_JSON';
  }
  for (const key of assertion.path.split('.')) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, key))
      return 'MISSING_FIELD';
    value = value[key];
  }
  return value === assertion.equals ? 'PASS' : 'MISMATCH';
}
