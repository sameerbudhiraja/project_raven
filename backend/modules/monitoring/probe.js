import { assertion } from '../../../shared/schemas/monitor.schema.js';
import { evaluateResponse } from '../../../shared/evaluate-response.js';
import { ApiError } from '../../utils/apiError.js';

// Standard result when site can't determine the working status of website.
export function gap(reason) {
  return { outcome: 'UNKNOWN', reason, status: null, durationMs: null };
}

// get the result from the req and match with user expectation and fields.
export async function checkEndpoint(network, url, expectation) {
  const { status, body, error } = await network.get(url, 65_536);
  if (error) return { status, reason: error, outcome: 'UNKNOWN' };
  const reason = evaluateResponse(expectation, status, body);
  return { status, reason, outcome: reason === 'PASS' ? 'PASS' : 'FAIL' };
}

// prepare monitoring expectations and calculate the performance and invoke the checkEndpoint
export async function probe(row, network) {
  const rule = row.assertion === null ? undefined : assertion.parse(row.assertion);
  const start = performance.now();
  try {
    const result = await checkEndpoint(network, row.url, {
      expectedStatus: row.expectedStatus,
      assertion: rule,
    });
    return {
      ...result,
      durationMs: Math.round(performance.now() - start),
    };
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UNSAFE_TARGET') return gap('UNSAFE_TARGET');
    return gap('UNAVAILABLE');
  }
}
