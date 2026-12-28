import { dashboard, dashboardChecks } from '../../../shared/schemas/dashboard.schema.js';
import {
  activation,
  challenge,
  verification,
  observation,
  monitor,
  monitorPage,
  monitorReceipt,
} from '../../../shared/schemas/monitor.schema.js';
import { checksPage, series, incidentPage } from '../../../shared/schemas/history.schema.js';
import { application, page, receipt } from '../../../shared/schemas/application.schema.js';
import { principal } from '../../../shared/schemas/auth.schema.js';
import { errorEnvelope } from '../../../shared/schemas/common.schema.js';

function monitorPath(id) {
  return '/monitors/' + encodeURIComponent(id);
}

function versionHeader(version) {
  return { 'If-Match': JSON.stringify(String(version)) };
}

async function readResponse(response) {
  if (response.status === 204) return;
  let data;
  try {
    data = await response.json();
  } catch (cause) {
    throw new Error('Could not reach Raven. Please try again.', { cause });
  }
  if (response.ok) return data;
  const result = errorEnvelope.safeParse(data);
  if (!result.success) throw new Error('Could not reach Raven. Please try again.');
  const { message, requestId } = result.data.error;
  throw new Error(message + ' (Request ' + requestId + ')');
}

const base = import.meta.env.VITE_API_BASE ?? '/api/v1';
export function client(getToken) {
  async function call(path, method = 'GET', body, headers) {
    const token = await getToken();
    if (!token) throw new Error('Session expired. Sign in again.');
    const response = await fetch(base + path, {
      method,
      cache: 'no-store',
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: JSON.stringify(body),
    });
    return readResponse(response);
  }
  function action(id, path, input, version) {
    return call(monitorPath(id) + '/' + path, 'POST', input, {
      'Idempotency-Key': crypto.randomUUID(),
      ...(version ? versionHeader(version) : {}),
    });
  }
  return {
    dashboard: async (window) =>
      dashboard.parse(await call('/dashboard?' + new URLSearchParams({ window }))),
    dashboardChecks: async (filters) =>
      dashboardChecks.parse(await call('/dashboard/checks?' + new URLSearchParams(filters))),
    dashboardIncidents: async (filters) =>
      incidentPage.parse(await call('/dashboard/incidents?' + new URLSearchParams(filters))),
    activate: async (id, version) => activation.parse(await action(id, 'activate', {}, version)),
    pause: async (id, version) =>
      monitor.parse(
        await call(monitorPath(id), 'PATCH', { state: 'PAUSED' }, versionHeader(version)),
      ),
    checks: async (id, cursor) =>
      checksPage.parse(
        await call(
          monitorPath(id) +
            '/checks?limit=10' +
            (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
        ),
      ),
    series: async (id) => series.parse(await call(monitorPath(id) + '/series?bucket=hour')),
    incidents: async (appId, id) =>
      incidentPage.parse(
        await call(
          '/apps/' +
            encodeURIComponent(appId) +
            '/incidents?limit=5&monitorId=' +
            encodeURIComponent(id),
        ),
      ),
    issue: async (id, method) => challenge.parse(await action(id, 'challenges', { method })),
    verify: async (id, challengeId) =>
      verification.parse(await action(id, 'verify', { challengeId })),
    check: async (id, version) => observation.parse(await action(id, 'check', {}, version)),
    monitors: async (appId, cursor) => {
      const path = '/apps/' + encodeURIComponent(appId) + '/monitors';
      return monitorPage.parse(
        await call(path + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '')),
      );
    },
    createMonitor: async (appId, input, key) =>
      monitorReceipt.parse(
        await call('/apps/' + encodeURIComponent(appId) + '/monitors', 'POST', input, {
          'Idempotency-Key': key,
        }),
      ),
    updateMonitor: async (id, version, input) =>
      monitor.parse(await call(monitorPath(id), 'PATCH', input, versionHeader(version))),
    archiveMonitor: async (id, version) => {
      await call(monitorPath(id), 'DELETE', undefined, versionHeader(version));
    },
    deleteApp: async (id) => {
      await call('/apps/' + encodeURIComponent(id), 'DELETE', undefined, { 'X-Confirm-App': id });
    },
    me: async () => principal.parse(await call('/me')),
    list: async (cursor) =>
      page.parse(await call('/apps' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''))),
    get: async (id) => application.parse(await call('/apps/' + encodeURIComponent(id))),
    create: async (input, key) =>
      receipt.parse(await call('/apps', 'POST', input, { 'Idempotency-Key': key })),
    patch: async (id, input) =>
      receipt.parse(await call('/apps/' + encodeURIComponent(id), 'PATCH', input)),
  };
}
