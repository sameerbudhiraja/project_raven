import { unsafe } from '../../backend/probes/network.js';
import { dashboard, dashboardChecks } from '../../shared/schemas/dashboard.schema.js';
import { ApplicationService } from '../../backend/modules/applications/application.service.js';
import { MonitorService } from '../../backend/modules/monitors/monitor.service.js';
import {
  claimCheck,
  finishCheck,
  runCheck,
} from '../../backend/modules/monitoring/check.service.js';
import { planChecks } from '../../backend/modules/monitoring/schedule.service.js';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, expect, test, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { database } from '../../backend/database/connection.js';
import { apiLogger } from '../../backend/config/logger.js';
import { createApp } from '../../backend/app.js';
import { testUrl } from '../fixtures/database.js';
import { origin, verify, token } from '../fixtures/session.js';

const db = database(testUrl());
const sql = new PrismaClient({ datasourceUrl: testUrl() });
const logger = apiLogger('error');
logger.silent = true;
const network = {
  validate: vi.fn(async () => {}),
  txt: vi.fn(),
  get: vi.fn(),
};
const instance = createApp({ db, network, logger, verify, origin, cursorSecret: randomUUID() });
const server = instance.app.listen(0, '127.0.0.1');
const prefix = 'user_' + randomUUID();
const alice = prefix + '_alice',
  bob = prefix + '_bob';
const input = { serviceName: 'checkout', environment: 'production' };
let base;
beforeAll(async () => {
  if (!server.listening) await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Server unavailable');
  base = 'http://127.0.0.1:' + address.port;
});
afterAll(async () => {
  server.close();
  await Promise.all([db.close(), sql.$disconnect()]);
});

async function request(
  path,
  subject,
  method = 'GET',
  body,
  key = randomUUID(),
  type = 'application/json',
  ifMatch,
  confirm,
  claims,
) {
  const response = await fetch(base + '/api/v1' + path, {
    method,
    headers: {
      ...(subject ? { authorization: 'Bearer ' + token(subject, claims) } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
      'Content-Type': type,
      ...(confirm ? { 'X-Confirm-App': confirm } : {}),
      ...(ifMatch ? { 'If-Match': ifMatch } : {}),
      Accept: 'application/json',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const data = response.status === 204 ? undefined : await response.json();
  const requestId = response.headers.get('x-request-id');
  expect(requestId).toBeTruthy();
  expect(response.headers.get('cache-control')).toBe('no-store');
  if (!response.ok) expect(data.error).toMatchObject({ requestId, message: expect.any(String) });
  return {
    status: response.status,
    code: data?.error?.code,
    data,
    requestId,
    headers: response.headers,
  };
}
test('concurrent first requests provision one account with a stable principal', async () => {
  const results = await Promise.all(Array.from({ length: 5 }, () => request('/me', alice)));
  const row = await sql.account.findUniqueOrThrow({ where: { clerkSubject: alice } });
  for (const result of results)
    expect(result.data).toEqual({ id: row.id, role: 'owner', emailVerified: true });
});
test('account restrictions and authentication cover all application routes', async () => {
  const operator = prefix + '_ops',
    disabled = prefix + '_disabled';
  await sql.account.createMany({
    data: [
      { clerkSubject: operator, role: 'operator' },
      { clerkSubject: disabled, disabledAt: new Date() },
    ],
  });
  expect((await request('/me', operator)).data.role).toBe('operator');
  expect(
    (
      await fetch(base + '/api/v1/me', {
        headers: { authorization: 'Bearer ' + token(alice), origin: 'https://other.example' },
      })
    ).status,
  ).toBe(403);
  expect(await request('/me', disabled)).toMatchObject({ status: 403, code: 'ACCOUNT_DISABLED' });
  expect(
    (await fetch(base + '/api/v1/me', { headers: { authorization: 'Bearer invalid' } })).status,
  ).toBe(401);
  for (const [path, method] of [
    ['/apps', 'GET'],
    ['/apps', 'POST'],
    ['/apps/x', 'GET'],
    ['/apps/x', 'DELETE'],
    ['/monitors/x/challenges', 'POST'],
    ['/monitors/x/verify', 'POST'],
    ['/monitors/x/check', 'POST'],
    ['/monitors/x/activate', 'POST'],
    ['/monitors/x/checks', 'GET'],
    ['/monitors/x/series', 'GET'],
    ['/apps/x/incidents', 'GET'],
    ['/dashboard', 'GET'],
    ['/dashboard/checks', 'GET'],
    ['/dashboard/incidents', 'GET'],
    ['/apps/x', 'PATCH'],
    ['/apps/x/monitors', 'GET'],
    ['/apps/x/monitors', 'POST'],
    ['/monitors/x', 'GET'],
    ['/monitors/x', 'PATCH'],
    ['/monitors/x', 'DELETE'],
  ]) {
    expect(await request(path, undefined, method)).toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    expect(await request(path, operator, method)).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect((await request(path, disabled, method)).code).toBe('ACCOUNT_DISABLED');
  }
});
test('registration, concurrent replay, preferences, audit and owner isolation', async () => {
  const key = randomUUID();
  const results = await Promise.all(
    Array.from({ length: 4 }, () => request('/apps', alice, 'POST', input, key)),
  );
  const receipt = results[0].data;
  expect(receipt).toEqual({ id: expect.any(String), emailEnabled: false, aiEnabled: false });
  for (const result of results) expect(result).toMatchObject({ status: 201, data: receipt });
  const appId = receipt.id;
  const path = '/apps/' + appId;
  expect((await request(path, alice)).data).toEqual({ ...receipt, ...input });
  expect((await request('/apps', alice, 'POST', input)).code).toBe('APP_EXISTS');
  expect(
    await request('/apps', alice, 'POST', { ...input, serviceName: 'different' }, key),
  ).toMatchObject({ status: 409, code: 'KEY_REUSED' });
  expect((await request('/apps', bob)).data).toEqual({ items: [], next: null });
  expect(await request(path, bob)).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  expect(await request(path, bob, 'PATCH', { aiEnabled: true })).toMatchObject({
    status: 404,
    code: 'NOT_FOUND',
  });
  const other = await request('/apps', bob, 'POST', input, key);
  expect(other.status).toBe(201);
  expect(other.data.id).not.toBe(appId);
  const patch = await request(path, alice, 'PATCH', { emailEnabled: true });
  expect(patch.data).toEqual({ ...receipt, emailEnabled: true });
  expect((await request(path, alice)).data.emailEnabled).toBe(true);
  expect((await request(path, alice)).data.aiEnabled).toBe(false);
  expect(
    (
      await request(
        '/apps',
        alice,
        'POST',
        { environment: 'production', serviceName: 'checkout' },
        key,
      )
    ).data,
  ).toEqual(receipt);
  const events = await sql.auditEvent.findMany({
    where: { appId },
    orderBy: { occurredAt: 'asc' },
  });
  const ownerId = (await request('/me', alice)).data.id;
  expect(events).toHaveLength(2);
  expect(events[0]).toMatchObject({ action: 'app.create', actor: ownerId, result: 'success' });
  expect(results.map((r) => r.requestId)).toContain(events[0]?.requestId);
  expect(events[1]).toMatchObject({
    action: 'app.preferences',
    actor: ownerId,
    requestId: patch.requestId,
  });
  await expect(sql.auditEvent.delete({ where: { id: events[0].id } })).rejects.toThrow();
  await expect(
    sql.application.update({ where: { id: appId }, data: { environment: 'staging' } }),
  ).rejects.toThrow();
  await expect(sql.application.create({ data: { ownerId, ...input } })).rejects.toMatchObject({
    code: 'P2002',
  });
  await expect(
    sql.application.create({ data: { ownerId, ...input, serviceName: 'INVALID' } }),
  ).rejects.toThrow();
  await expect(
    sql.application.create({ data: { ownerId: randomUUID(), ...input } }),
  ).rejects.toMatchObject({ code: 'P2003' });
  await expect(
    sql.idempotency.updateMany({ where: { ownerId }, data: { resultRef: other.data.id } }),
  ).rejects.toMatchObject({ code: 'P2003' });
  const saved = await sql.idempotency.findFirstOrThrow({ where: { ownerId, key } });
  expect(saved.expiresAt.getTime() - saved.createdAt.getTime()).toBeCloseTo(86400000, -3);
  await sql.idempotency.update({
    where: { id: saved.id },
    data: { createdAt: new Date(0), expiresAt: new Date(1) },
  });
  expect(
    (await request('/apps', alice, 'POST', { ...input, serviceName: 'another' }, key)).status,
  ).toBe(201);
});
test('a failed audit rolls back application creation and its replay receipt', async () => {
  const subject = prefix + '_rollback';
  const user = (await request('/me', subject)).data;
  const key = randomUUID();
  const applications = new ApplicationService(db.client);
  // AuditEvent.requestId is limited to 64 characters. Force the last insert to fail.
  await expect(applications.create(user, input, key, 'x'.repeat(65))).rejects.toMatchObject({
    code: 'P2000',
  });
  expect(await sql.application.count({ where: { ownerId: user.id } })).toBe(0);
  expect(await sql.idempotency.count({ where: { ownerId: user.id, key } })).toBe(0);
  expect((await request('/apps', subject, 'POST', input, key)).status).toBe(201);
});

test('only verified owners can opt into email', async () => {
  const subject = prefix + '_unverified';
  const { data } = await request('/apps', subject, 'POST', input);
  const path = '/apps/' + data.id;
  expect(
    await request(path, subject, 'PATCH', { aiEnabled: true, emailEnabled: true }),
  ).toMatchObject({ status: 409, code: 'EMAIL_UNVERIFIED' });
  expect((await request(path, subject)).data.aiEnabled).toBe(false);
  expect((await request(path, subject, 'PATCH', { aiEnabled: true })).data.aiEnabled).toBe(true);
});
test('keyset pagination handles ties, bounds, tampering and owner binding', async () => {
  const subject = prefix + '_list';
  const ownerId = (await request('/me', subject)).data.id;
  const createdAt = new Date();
  await sql.application.createMany({
    data: Array.from({ length: 26 }, (_, i) => ({
      ownerId,
      createdAt,
      ...input,
      serviceName: 'api-' + i,
    })),
  });
  const first = (await request('/apps', subject)).data;
  expect(first.items).toHaveLength(25);
  const path = '/apps?cursor=' + first.next;
  const last = (await request(path, subject)).data;
  expect(last.items).toHaveLength(1);
  expect(last.next).toBeNull();
  const ids = [...first.items, ...last.items].map((item) => item.id);
  expect(ids).toEqual([...new Set(ids)].sort().reverse());
  expect((await request('/apps?limit=1', subject)).data.items).toHaveLength(1);
  for (const query of [path + 'x', '/apps?cursor=', '/apps?cursor=' + 'a'.repeat(513)])
    expect(await request(query, subject)).toMatchObject({ status: 400, code: 'BAD_CURSOR' });
  expect((await request(path, bob)).code).toBe('BAD_CURSOR');
});
test('strict params, query, body, content type and idempotency key', async () => {
  const subject = prefix + '_invalid';
  for (const path of [
    '/me?x=1',
    '/apps?ownerId=a',
    '/apps?limit=0',
    '/apps?limit=101',
    '/apps?limit=2&limit=1',
    '/apps/a.b',
  ])
    expect((await request(path, subject)).status).toBe(422);
  for (const value of [
    { ...input, ownerId: 'other' },
    { ...input, aiEnabled: true },
    { ...input, environment: 'dev' },
    null,
    {},
  ])
    expect((await request('/apps', subject, 'POST', value)).code).toBe('INVALID_INPUT');
  for (const value of [{}, { ownerId: 'other' }, { environment: 'staging' }, { emailEnabled: 1 }])
    expect((await request('/apps/id', subject, 'PATCH', value)).code).toBe('INVALID_INPUT');
  expect((await request('/apps', subject, 'POST', input, '')).status).toBe(422);
  expect((await request('/apps', subject, 'POST', input, 'bad')).status).toBe(422);
  expect((await request('/apps', subject, 'POST', '{')).code).toBe('BAD_JSON');
  expect((await request('/apps', subject, 'POST', input, randomUUID(), 'text/plain')).code).toBe(
    'MEDIA_TYPE',
  );
  expect((await request('/apps', subject, 'POST', { x: 'a'.repeat(16384) })).code).toBe(
    'TOO_LARGE',
  );
});
test('rate limit applies to one account and returns retry seconds', async () => {
  const subject = prefix + '_limited';
  for (let i = 0; i < 30; i++) await request('/apps', subject, 'POST', {});
  const blocked = await request('/apps', subject, 'POST', {});
  expect(blocked.code).toBe('RATE_LIMITED');
  expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  expect((await request('/apps', subject)).status).toBe(200);
});
const draft = {
  url: 'https://api.example.com/health',
  expectedStatus: 200,
  intervalSec: 300,
  assertion: { path: 'db.ready', equals: true },
};

test('monitor drafts are owner-scoped, replayable, versioned and audited', async () => {
  const owner = prefix + '_monitors';
  const appId = (await request('/apps', owner, 'POST', input)).data.id;
  const list = '/apps/' + appId + '/monitors';
  const key = randomUUID();
  for (const method of ['GET', 'POST']) {
    expect(await request(list, bob, method, method === 'POST' ? draft : undefined)).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  }
  expect((await request(list, owner, 'POST', draft, '')).status).toBe(422);
  expect((await request(list, owner, 'POST', { ...draft, url: 'http://localhost' })).code).toBe(
    'UNSAFE_TARGET',
  );
  expect((await request(list, owner, 'POST', { ...draft, ownerId: bob })).code).toBe(
    'INVALID_INPUT',
  );
  const created = await Promise.all(
    Array.from({ length: 3 }, () => request(list, owner, 'POST', draft, key)),
  );
  const receipt = created[0].data;
  expect(receipt).toEqual({ id: expect.any(String), state: 'DRAFT', version: 1 });
  for (const response of created) expect(response).toMatchObject({ status: 201, data: receipt });
  const path = '/monitors/' + receipt.id;
  const change = (body, version = '"1"', subject = owner) =>
    request(path, subject, 'PATCH', body, '', 'application/json', version);
  const archive = (version, subject = owner) =>
    request(path, subject, 'DELETE', undefined, '', 'application/json', version);
  expect((await request(path, bob)).status).toBe(404);
  expect((await change({ expectedStatus: 202 }, '"1"', bob)).status).toBe(404);
  expect((await archive('"1"', bob)).status).toBe(404);
  expect((await request(list, owner, 'POST', { ...draft, expectedStatus: 202 }, key)).code).toBe(
    'KEY_REUSED',
  );
  const detail = await request(path, owner);
  expect(detail.headers.get('etag')).toBe('"1"');
  expect(detail.data).toEqual({
    ...draft,
    ...receipt,
    verified: false,
    proofUntil: null,
    nextDueAt: null,
    recovering: false,
    health: null,
    coverage: 'UNKNOWN',
    incidentId: null,
  });
  expect((await request(list, owner)).data).toEqual({ items: [detail.data], next: null });
  expect((await change({ intervalSec: 600 }, '')).code).toBe('VERSION_REQUIRED');
  expect((await archive('')).status).toBe(428);
  expect((await change({ intervalSec: 600 }, '1')).status).toBe(422);
  expect((await change({ url: 'http://localhost' })).code).toBe('UNSAFE_TARGET');
  expect((await change({ assertion: { equals: 1 } })).code).toBe('INVALID_INPUT');
  const edits = await Promise.all([change({ assertion: null }), change({ assertion: null })]);
  expect(edits.map((r) => r.status).sort()).toEqual([200, 412]);
  expect(edits.find((r) => r.status === 200)?.data).toEqual({
    ...detail.data,
    version: 2,
    assertion: null,
  });
  expect(
    (
      await request(
        list,
        owner,
        'POST',
        {
          assertion: { equals: true, path: 'db.ready' },
          expectedStatus: 200,
          intervalSec: 300,
          url: 'https://API.example.com:443/health',
        },
        key,
      )
    ).data,
  ).toEqual(receipt);
  expect((await archive('"1"')).code).toBe('VERSION_CONFLICT');
  expect((await archive('"2"')).status).toBe(204);
  expect((await request(list, owner)).data.items).toEqual([]);
  expect((await request(list + '?state=ARCHIVED', owner)).data.items).toEqual([
    { ...detail.data, assertion: null, state: 'ARCHIVED', version: 3 },
  ]);
  expect((await change({ intervalSec: 900 }, '"3"')).code).toBe('INVALID_STATE');
  const events = await sql.auditEvent.findMany({ where: { appId, resource: receipt.id } });
  expect(events.map((e) => e.action).sort()).toEqual([
    'monitor.archive',
    'monitor.create',
    'monitor.update',
  ]);
});

test('owner quota spans applications, survives competing creates and releases on archive', async () => {
  const owner = prefix + '_quota';
  const lists = await Promise.all(
    ['api', 'web'].map(async (serviceName) => {
      const result = await request('/apps', owner, 'POST', { ...input, serviceName });
      return '/apps/' + result.data.id + '/monitors';
    }),
  );
  const list = lists[0];
  const key = randomUUID();
  const first = await request(list, owner, 'POST', draft, key);
  for (let i = 0; i < 8; i++) expect((await request(list, owner, 'POST', draft)).status).toBe(201);
  const results = await Promise.all(lists.map((path) => request(path, owner, 'POST', draft)));
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 409)?.code).toBe('MONITOR_LIMIT');
  expect((await request(list, owner, 'POST', draft, key)).data).toEqual(first.data);
  const page = (await request(list + '?limit=2', owner)).data;
  expect(page.items).toHaveLength(2);
  expect(page.next).toBeTruthy();
  const next = (await request(list + '?cursor=' + page.next, owner)).data;
  expect(next.next).toBeNull();
  expect(next.items).toContainEqual(expect.objectContaining({ id: first.data.id }));
  for (const path of [lists[1] + '?cursor=', list + '?state=ARCHIVED&cursor=', '/apps?cursor=']) {
    expect((await request(path + page.next, owner)).code).toBe('BAD_CURSOR');
  }
  expect(
    (
      await request(
        '/monitors/' + first.data.id,
        owner,
        'DELETE',
        undefined,
        '',
        'application/json',
        '"1"',
      )
    ).status,
  ).toBe(204);
  expect((await request(lists[1], owner, 'POST', draft)).status).toBe(201);
});

const erase = (owner, id, confirm = id, claims) =>
  request(
    '/apps/' + id,
    owner,
    'DELETE',
    undefined,
    '',
    'application/json',
    undefined,
    confirm,
    claims,
  );

test('erasure requires the owner, confirmation and fresh authentication, and releases the name', async () => {
  const owner = prefix + '_erase';
  const key = randomUUID();
  const appId = (await request('/apps', owner, 'POST', input, key)).data.id;
  const path = '/apps/' + appId;
  const list = path + '/monitors';
  const monitorId = (await request(list, owner, 'POST', draft)).data.id;
  const monitor = '/monitors/' + monitorId;
  await request(path, owner, 'PATCH', { aiEnabled: true });
  await request(monitor + '/challenges', owner, 'POST', { method: 'dns' });
  expect((await erase(bob, appId)).status).toBe(404);
  for (const value of ['', randomUUID()])
    expect((await erase(owner, appId, value)).code).toBe('CONFIRM_REQUIRED');
  for (const fva of [undefined, [-1, -1], [10, -1]])
    expect((await erase(owner, appId, appId, { fva })).code).toBe('RECENT_AUTH_REQUIRED');
  expect((await request(path, owner)).data.aiEnabled).toBe(true);
  const deleted = await erase(owner, appId);
  expect(deleted).toMatchObject({ status: 202, data: { id: appId, state: 'DELETING' } });
  for (const route of [path, list, monitor]) expect((await request(route, owner)).status).toBe(404);
  expect((await request('/apps', owner)).data.items).toEqual([]);
  expect((await request(list, owner, 'POST', draft)).status).toBe(404);
  expect((await request(path, owner, 'PATCH', { aiEnabled: true })).status).toBe(404);
  expect((await erase(owner, appId)).status).toBe(404);
  expect(await sql.challenge.count({ where: { appId } })).toBe(0);
  expect(await sql.monitor.count({ where: { appId } })).toBe(0);
  expect(
    await sql.auditEvent.count({
      where: { appId, action: 'app.delete', requestId: deleted.requestId },
    }),
  ).toBe(1);
  expect((await request('/apps', owner, 'POST', input, key)).status).toBe(410);
  expect((await request('/apps', owner, 'POST', input)).status).toBe(201);
});

test('exact DNS proof, replay, scoped checks, expiry and invalidation', async () => {
  const owner = prefix + '_dns';
  const id = (await request('/apps', owner, 'POST', input)).data.id;
  const monitorId = (await request('/apps/' + id + '/monitors', owner, 'POST', draft)).data.id;
  const path = '/monitors/' + monitorId;
  const issue = (key = randomUUID()) =>
    request(path + '/challenges', owner, 'POST', { method: 'dns' }, key);
  const verify = (challengeId, key = randomUUID()) =>
    request(path + '/verify', owner, 'POST', { challengeId }, key);
  const check = (version, key = randomUUID()) =>
    request(
      path + '/check',
      owner,
      'POST',
      {},
      key,
      'application/json',
      JSON.stringify(String(version)),
    );
  expect((await check(1)).code).toBe('PROOF_REQUIRED');
  expect(network.get).not.toHaveBeenCalled();
  expect((await request(path + '/challenges', bob, 'POST', { method: 'dns' })).status).toBe(404);
  const first = (await issue()).data;
  const key = randomUUID();
  const current = (await issue(key)).data;
  expect(current.location).toBe('_raven.api.example.com');
  expect((await issue(key)).data).toEqual({
    id: current.id,
    location: current.location,
    expiresAt: current.expiresAt,
  });
  expect((await verify(first.id)).code).toBe('PROOF_EXPIRED');
  network.txt.mockResolvedValueOnce([first.value]).mockResolvedValueOnce([current.value]);
  expect((await verify(current.id)).code).toBe('PROOF_PENDING');
  const proofKey = randomUUID();
  expect((await verify(current.id, proofKey)).data).toEqual({ verified: true, version: 2 });
  expect(network.txt).toHaveBeenCalledWith('_raven.api.example.com');
  expect((await verify(current.id, proofKey)).data.version).toBe(2);
  expect((await verify(current.id)).status).toBe(410);
  expect((await request(path, owner)).data.verified).toBe(true);
  expect((await check(1)).status).toBe(412);
  network.get
    .mockResolvedValueOnce({ status: 200, body: '{"db":{"ready":true},"private":"hidden"}' })
    .mockResolvedValueOnce({ status: 200, body: '{"db":{"ready":false}}' });
  const runKey = randomUUID();
  const [pass, overlap] = await Promise.all([check(2, runKey), check(2, runKey)]);
  expect(overlap.data).toEqual(pass.data);
  expect(pass.data).toMatchObject({ status: 200, outcome: 'PASS' });
  expect(JSON.stringify(pass.data)).not.toContain('hidden');
  expect((await check(2, runKey)).data).toEqual(pass.data);
  expect((await check(2)).data).toMatchObject({ reason: 'MISMATCH', outcome: 'FAIL' });
  expect(network.get).toHaveBeenCalledTimes(2);
  await sql.monitor.update({ where: { id: monitorId }, data: { proofUntil: new Date(0) } });
  expect((await check(2)).code).toBe('PROOF_REQUIRED');
  const pending = (await issue()).data;
  await sql.challenge.update({ where: { id: pending.id }, data: { expiresAt: new Date(0) } });
  expect((await verify(pending.id)).code).toBe('PROOF_EXPIRED');
  const fresh = (await issue()).data;
  network.txt.mockResolvedValueOnce([fresh.value]);
  expect((await verify(fresh.id)).status).toBe(200);
  const edit = await request(
    path,
    owner,
    'PATCH',
    { url: 'https://api.example.com/other' },
    '',
    'application/json',
    '"3"',
  );
  expect(edit.data).toMatchObject({ verified: false, proofUntil: null, version: 4 });
  expect((await check(4)).code).toBe('PROOF_REQUIRED');
});

test('HTTPS uses the fixed path and in-flight observations cannot survive deletion', async () => {
  const owner = prefix + '_https';
  const appId = (await request('/apps', owner, 'POST', input)).data.id;
  const row = (
    await request('/apps/' + appId + '/monitors', owner, 'POST', {
      ...draft,
      url: 'http://other.example.com/status',
    })
  ).data;
  const path = '/monitors/' + row.id;
  const token = (await request(path + '/challenges', owner, 'POST', { method: 'http' })).data;
  expect(token.location).toBe('https://other.example.com/.well-known/raven-verification');
  network.get.mockResolvedValueOnce({ status: 200, body: token.value });
  expect((await request(path + '/verify', owner, 'POST', { challengeId: token.id })).status).toBe(
    200,
  );
  expect(network.get).toHaveBeenLastCalledWith(token.location, 1024);
  network.get.mockImplementationOnce(async () => {
    expect((await erase(owner, appId)).status).toBe(202);
    return { status: 200, body: '{}' };
  });
  expect(
    (await request(path + '/check', owner, 'POST', {}, randomUUID(), 'application/json', '"2"'))
      .status,
  ).toBe(404);
  expect(await sql.monitor.count({ where: { appId } })).toBe(0);
});

test('manual checks share the host concurrency limit with verification and release it after completion', async () => {
  const owner = prefix + '_shared_limit';
  const appId = (await request('/apps', owner, 'POST', input)).data.id;
  const host = 'shared.example.com';
  const monitor = await sql.monitor.create({
    data: {
      ...draft,
      appId,
      url: 'https://' + host + '/health',
      verifiedHost: host,
      proofUntil: new Date(Date.now() + 60000),
    },
  });
  const path = '/monitors/' + monitor.id;
  const challenge = (await request(path + '/challenges', owner, 'POST', { method: 'dns' })).data;
  const verifyHost = () => request(path + '/verify', owner, 'POST', { challengeId: challenge.id });
  const response = Promise.withResolvers();
  const read = vi.fn(() => response.promise);
  network.get.mockImplementationOnce(read).mockImplementationOnce(read);
  const checks = Promise.all(
    [1, 2].map(() =>
      request(path + '/check', owner, 'POST', {}, randomUUID(), 'application/json', '"1"'),
    ),
  );
  network.txt.mockResolvedValueOnce([challenge.value]);
  try {
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(await verifyHost()).toMatchObject({ status: 409, code: 'IN_PROGRESS' });
  } finally {
    response.resolve({ status: 200, body: '{"db":{"ready":true}}' });
    await checks;
  }
  expect((await checks).map((result) => result.status)).toEqual([200, 200]);
  expect((await verifyHost()).data).toEqual({ verified: true, version: 2 });
  expect(await sql.checkJob.count({ where: { monitorId: monitor.id } })).toBe(0);
});

test('activation, duplicate dispatch, ordered incidents, history, pause, resume and stale leases', async () => {
  const owner = prefix + '_schedule';
  const appId = (await request('/apps', owner, 'POST', input)).data.id;
  const app = '/apps/' + appId;
  const id = (
    await request(app + '/monitors', owner, 'POST', {
      ...draft,
      url: 'https://schedule.example.com/health',
    })
  ).data.id;
  const path = '/monitors/' + id;
  const activate = (version, key = randomUUID(), user = owner) =>
    request(
      path + '/activate',
      user,
      'POST',
      {},
      key,
      'application/json',
      JSON.stringify(String(version)),
    );
  const edit = (version, body) =>
    request(path, owner, 'PATCH', body, '', 'application/json', JSON.stringify(String(version)));
  const current = () => sql.monitor.findUniqueOrThrow({ where: { id } });
  expect((await activate(1)).code).toBe('PROOF_REQUIRED');
  expect((await activate(1, randomUUID(), bob)).status).toBe(404);
  const challenge = (await request(path + '/challenges', owner, 'POST', { method: 'dns' })).data;
  network.txt.mockResolvedValueOnce([challenge.value]);
  expect(
    (await request(path + '/verify', owner, 'POST', { challengeId: challenge.id })).status,
  ).toBe(200);
  const key = randomUUID();
  const active = await activate(2, key);
  expect(active.data).toMatchObject({ state: 'ACTIVE', version: 3 });
  expect((await activate(2, key)).data).toEqual(active.data);
  expect((await activate(2)).status).toBe(412);
  expect((await request(app + '/monitors', owner)).data.items[0].state).toBe('ACTIVE');
  const base = Math.floor(Date.now() / 3600000) * 3600000 - 3600000;
  let time = base;
  const clock = () => new Date(time);
  await sql.monitor.update({ where: { id }, data: { nextDueAt: new Date(time) } });
  const fail = { status: 503, body: '{}' };
  const pass = { status: 200, body: '{"db":{"ready":true}}' };
  const timeline = [fail, fail, pass, null, pass, pass];
  for (const [i, sample] of timeline.entries()) {
    time = base + 300000 * i + (sample ? 0 : 61000);
    const jobs = (await Promise.all([planChecks(sql, clock()), planChecks(sql, clock())])).flat();
    const job = await sql.checkJob.findUniqueOrThrow({
      where: { monitorId_scheduledAt: { monitorId: id, scheduledAt: new Date(base + i * 300000) } },
    });
    if (sample) {
      expect(jobs.filter((value) => value === job.id)).toHaveLength(1);
      network.get.mockResolvedValueOnce(sample);
      await Promise.all([
        runCheck(sql, job.id, network, clock),
        runCheck(sql, job.id, network, clock),
      ]);
    } else expect(job.reason).toBe('MISSED');
    const row = await current();
    expect(row.health).toBe(['SUSPECT', 'DOWN', 'DOWN', 'DOWN', 'DOWN', 'UP'][i]);
    expect(!!row.recoveryAt).toBe(i === 2 || i === 4);
    if (i === 1) {
      expect((await edit(3, { intervalSec: 600 })).code).toBe('OPEN_INCIDENT');
      expect(
        (await request(path, owner, 'DELETE', undefined, '', 'application/json', '"3"')).code,
      ).toBe('OPEN_INCIDENT');
    }
    if (i === 3) expect(row.coverage).toBe('UNKNOWN');
  }
  const incident = await sql.incident.findFirstOrThrow({
    where: { monitorId: id },
    include: { events: true },
  });
  expect(incident.state).toBe('RESOLVED');
  expect(incident.firstFailedAt.getTime()).toBe(base);
  expect(incident.openedAt.getTime()).toBe(base + 300000);
  expect(incident.recoveredAt.getTime()).toBe(base + 1200000);
  expect(incident.resolvedAt.getTime()).toBe(base + 1500000);
  expect(incident.events.map((e) => e.kind).sort()).toEqual(['OPENED', 'RESOLVED']);
  expect(incident.events.every((e) => e.delivery === 'SKIPPED')).toBe(true);
  const history = (await request(path + '/series?bucket=hour', owner)).data;
  expect(history.items[0]).toMatchObject({
    pass: 3,
    fail: 2,
    unknown: 1,
    uptime: 0.6,
    coverage: 5 / 6,
    durationCount: 5,
  });
  const page = (await request(path + '/checks?limit=2', owner)).data;
  expect(page.items).toHaveLength(2);
  expect((await request(path + '/checks?cursor=' + page.next, owner)).data.items).toHaveLength(4);
  expect((await request(app + '/incidents?monitorId=' + id, owner)).data.items[0].state).toBe(
    'RESOLVED',
  );
  const snapshot = dashboard.parse((await request('/dashboard', owner)).data);
  expect(snapshot.overall.metrics).toMatchObject({
    pass: 3,
    fail: 2,
    unknown: 1,
    uptime: 0.6,
    coverage: 5 / 6,
    durationCount: 5,
  });
  expect(snapshot.overall.failures).toEqual([{ reason: 'STATUS', count: 2 }]);
  expect((await request('/dashboard/incidents?state=RESOLVED', owner)).data.items[0].id).toBe(
    incident.id,
  );
  expect((await request('/dashboard/incidents?monitorId=' + id, bob)).status).toBe(404);
  for (const url of [app + '/incidents', path + '/series', path + '/checks'])
    expect((await request(url, bob)).status).toBe(404);
  time = base + 1800000;
  await planChecks(sql, clock());
  const pending = await sql.checkJob.findFirstOrThrow({ where: { monitorId: id, state: 'READY' } });
  time += 6000;
  expect(await planChecks(sql, clock())).toContain(pending.id);
  const lost = await claimCheck(sql, pending.id, clock);
  time += 21000;
  expect(await planChecks(sql, clock())).toContain(pending.id);
  const second = await claimCheck(sql, pending.id, clock);
  const stale = { reason: 'STATUS', outcome: 'FAIL', status: 503, durationMs: 50 };
  await finishCheck(sql, pending.id, lost.token, stale, clock);
  expect((await current()).health).toBe('UP');
  expect((await edit(3, { state: 'PAUSED' })).data).toMatchObject({
    state: 'PAUSED',
    nextDueAt: null,
  });
  await finishCheck(sql, pending.id, second.token, stale, clock);
  expect((await sql.checkJob.findUniqueOrThrow({ where: { id: pending.id } })).state).toBe(
    'CANCELLED',
  );
  expect((await activate(4)).data.state).toBe('ACTIVE');
  await sql.monitor.update({ where: { id }, data: { proofUntil: new Date(time - 1) } });
  await planChecks(sql, clock());
  expect((await current()).state).toBe('PAUSED');
  expect((await erase(owner, appId)).status).toBe(202);
  expect(await sql.checkJob.count({ where: { monitorId: id } })).toBe(0);
  expect(await sql.incidentEvent.count({ where: { appId } })).toBe(0);
}, 20000);

test('capacity is reserved once, an edit fences an active job and a URL change requires new proof', async () => {
  const owner = prefix + '_cap';
  const appId = (await request('/apps', owner, 'POST', input)).data.id;
  const user = (await request('/me', owner)).data;
  const service = new MonitorService(db.client, network, 1);
  const create = async () =>
    sql.monitor.create({
      data: {
        ...draft,
        appId,
        verifiedHost: 'api.example.com',
        proofUntil: new Date(Date.now() + 86400000),
      },
    });
  const targets = await Promise.all([create(), create()]);
  const activate = (id) => service.activate(user, id, 1, randomUUID(), randomUUID());
  const results = await Promise.allSettled(targets.map((row) => activate(row.id)));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find((r) => r.status === 'rejected')).toMatchObject({
    reason: { code: 'CAPACITY' },
  });
  const active = await sql.monitor.findFirstOrThrow({ where: { appId, state: 'ACTIVE' } });
  const other = targets.find((row) => row.id !== active.id);
  const path = '/monitors/' + active.id;
  const clock = () => active.nextDueAt;
  await planChecks(sql, clock());
  const job = await sql.checkJob.findFirstOrThrow({ where: { monitorId: active.id } });
  const prior = await claimCheck(sql, job.id, clock);
  const patch = (version, body) =>
    request(path, owner, 'PATCH', body, '', 'application/json', version);
  expect((await patch('"2"', { intervalSec: 900 })).data).toMatchObject({
    state: 'ACTIVE',
    version: 3,
    intervalSec: 900,
  });
  await finishCheck(
    sql,
    job.id,
    prior.token,
    {
      status: 200,
      reason: 'PASS',
      outcome: 'PASS',
      durationMs: 1,
    },
    clock,
  );
  expect((await request(path, owner)).data.health).toBeNull();
  expect((await patch('"3"', { url: 'https://new.example.com/health' })).data).toMatchObject({
    state: 'DRAFT',
    verified: false,
    nextDueAt: null,
  });
  expect(await activate(other.id)).toMatchObject({ state: 'ACTIVE' });
  await erase(owner, appId);
});

test('dashboard scopes samples across applications, merges raw latency and paginates tied timestamps', async () => {
  const owner = prefix + '_dashboard';
  const second = prefix + '_other_dashboard';
  const appIds = [];
  async function addMonitor(subject, serviceName) {
    const appId = (await request('/apps', subject, 'POST', { ...input, serviceName })).data.id;
    appIds.push([subject, appId]);
    const monitorId = (await request('/apps/' + appId + '/monitors', subject, 'POST', draft)).data
      .id;
    return { appId, monitorId };
  }
  const first = await addMonitor(owner, 'first');
  const other = await addMonitor(owner, 'second');
  const foreign = await addMonitor(second, 'outside');
  const archived = await addMonitor(owner, 'archived');
  await sql.monitor.update({ where: { id: archived.monitorId }, data: { state: 'ARCHIVED' } });
  const now = Date.now();
  function sample(scope, minutes, outcome, status, durationMs, reason, intervalSec = 60) {
    const at = new Date(now - minutes * 60000);
    return {
      ...scope,
      scheduledAt: at,
      dispatchAt: at,
      observedAt: at,
      version: 1,
      intervalSec,
      state: 'FINAL',
      outcome,
      status,
      durationMs,
      reason,
    };
  }
  await sql.checkJob.createMany({
    data: [
      sample(first, 25, 'PASS', 200, 20, 'PASS', 300),
      sample(first, 15, 'FAIL', 200, 40, 'MISMATCH'),
      sample(other, 15, 'FAIL', 503, 500, 'STATUS'),
      sample(other, 12, 'UNKNOWN', null, 9999, 'UNAVAILABLE'),
      sample(first, 75, 'PASS', 200, 12, 'PASS'),
      sample(foreign, 8, 'FAIL', 500, 501, 'STATUS'),
      sample(archived, 8, 'FAIL', 500, 502, 'STATUS'),
      { ...sample(first, 9, null, null, null, null), state: 'CANCELLED', observedAt: null },
    ],
  });
  const result = await request('/dashboard?window=1h', owner);
  expect(result.status).toBe(200);
  const view = dashboard.parse(result.data);
  expect(view.monitors.map((item) => item.id)).toEqual([first.monitorId, other.monitorId]);
  expect(view.overall.metrics).toMatchObject({
    total: 4,
    pass: 1,
    fail: 2,
    unknown: 1,
    availability: 5 / 7,
    uptime: 1 / 3,
    coverage: 3 / 4,
    durationCount: 3,
    meanMs: 560 / 3,
    p50Ms: 40,
    p95Ms: 500,
    p99Ms: 500,
  });
  expect(view.monitors[0].metrics.p95Ms).toBe(40);
  expect(view.overall.series.reduce((sum, row) => sum + row.total, 0)).toBe(4);
  expect(view.overall.failures).toEqual([
    { reason: 'MISMATCH', count: 1 },
    { reason: 'STATUS', count: 1 },
  ]);
  expect((await request('/dashboard?window=7d', owner)).data.overall.metrics.total).toBe(5);
  expect((await request('/dashboard?window=90d', owner)).status).toBe(422);
  expect((await request('/dashboard?ownerId=other', owner)).status).toBe(422);
  const path = '/dashboard/checks?window=1h&limit=1&outcome=FAIL';
  const page = dashboardChecks.parse((await request(path, owner)).data);
  const next = await request(path + '&cursor=' + page.next, owner);
  expect(next.data.next).toBeNull();
  expect(next.data.items[0].id).not.toBe(page.items[0].id);
  expect((await request(path + '&cursor=' + page.next, second)).code).toBe('BAD_CURSOR');
  expect((await request(path.replace('FAIL', 'PASS') + '&cursor=' + page.next, owner)).code).toBe(
    'BAD_CURSOR',
  );
  expect((await request('/dashboard/checks?monitorId=' + foreign.monitorId, owner)).status).toBe(
    404,
  );
  expect(
    (await request('/dashboard/checks?monitorId=' + other.monitorId, owner)).data.items,
  ).toHaveLength(2);
  const past = (days) => new Date(now - days * 86400000);
  await sql.incident.createMany({
    data: [
      {
        ...first,
        state: 'RESOLVED',
        version: 1,
        reason: 'STATUS',
        firstFailedAt: past(14),
        openedAt: past(13),
        recoveredAt: past(11),
        resolvedAt: past(10),
      },
      {
        ...other,
        state: 'OPEN',
        version: 1,
        reason: 'MISMATCH',
        firstFailedAt: past(102),
        openedAt: past(101),
      },
      {
        ...foreign,
        state: 'OPEN',
        version: 1,
        reason: 'MISMATCH',
        firstFailedAt: past(10),
        openedAt: past(9),
      },
    ],
  });
  const incidents = '/dashboard/incidents';
  const current = await request(incidents + '?window=1h', owner);
  expect(current.data.items.map((row) => row.monitorId)).toEqual([other.monitorId]);
  const retained = await request(incidents + '?window=retained&limit=1', owner);
  expect(retained.data.items[0].monitorId).toBe(first.monitorId);
  expect(retained.data.next).toBeTruthy();
  const older = await request(incidents + '?window=retained&cursor=' + retained.data.next, owner);
  expect(older.data.items.map((row) => row.monitorId)).toEqual([other.monitorId]);
  expect((await request('/dashboard/checks?window=retained', owner)).status).toBe(422);
  for (const [subject, appId] of appIds) await erase(subject, appId);
  const empty = dashboard.parse((await request('/dashboard', owner)).data);
  expect(empty.monitors).toEqual([]);
  expect(empty.overall.metrics.total).toBe(0);
});

test('admins can exceed the monitor quota without bypassing account, host or request checks', async () => {
  const subject = prefix + '_admin';
  await sql.account.create({ data: { clerkSubject: subject, role: 'admin' } });
  const admin = (await request('/me', subject)).data;
  expect(admin.role).toBe('admin');
  const appId = (await request('/apps', subject, 'POST', input)).data.id;
  const list = '/apps/' + appId + '/monitors';
  const regular = prefix + '_regular';
  const otherApp = (await request('/apps', regular, 'POST', input)).data.id;
  try {
    for (let n = 0; n < 11; n++) {
      const created = await request(list, subject, 'POST', {
        ...draft,
        url: 'https://admin.example.com/check/' + n,
      });
      expect(created.status).toBe(201);
    }
    expect((await request(list, subject, 'POST', { ...draft, url: 'http://127.0.0.1' })).code).toBe(
      'UNSAFE_TARGET',
    );
    expect((await request(list, subject, 'POST', { ...draft, verified: true })).code).toBe(
      'INVALID_INPUT',
    );
    const monitors = (await request(list, subject)).data.items;
    expect(monitors).toHaveLength(11);
    const [item, another] = monitors;
    const path = '/monitors/' + item.id;
    expect(item).toMatchObject({ verified: false, proofUntil: null });
    expect((await request(path, bob)).status).toBe(404);
    const owner = (
      await request('/me', regular, 'GET', undefined, undefined, undefined, undefined, undefined, {
        role: 'admin',
      })
    ).data;
    expect(owner.role).toBe('owner');
    expect((await request('/apps/' + otherApp, subject)).status).toBe(404);
    expect((await request('/apps/' + otherApp + '/monitors', subject, 'POST', draft)).status).toBe(
      404,
    );
    const action = (name, version = 1) =>
      request(
        path + '/' + name,
        subject,
        'POST',
        {},
        randomUUID(),
        'application/json',
        JSON.stringify(String(version)),
      );
    expect((await action('activate', 2)).code).toBe('VERSION_CONFLICT');
    network.validate.mockRejectedValueOnce(unsafe());
    expect((await action('activate')).code).toBe('UNSAFE_TARGET');
    expect(network.validate).toHaveBeenCalledWith(item.url);
    network.get.mockRejectedValueOnce(unsafe());
    expect((await action('check')).code).toBe('UNSAFE_TARGET');
    for (let n = 0; n < 4; n++) {
      network.get.mockResolvedValueOnce({ status: 200, body: '{"db":{"ready":true}}' });
      expect((await action('check')).data.outcome).toBe('PASS');
    }
    expect((await action('check')).status).toBe(429);
    const active = await action('activate');
    expect(active.data).toMatchObject({ state: 'ACTIVE', version: 2 });
    const service = new MonitorService(sql, network, 1);
    // Regular users retain their slot even with an active admin monitor.
    const verified = await sql.monitor.create({
      data: {
        ...draft,
        appId: otherApp,
        verifiedHost: 'api.example.com',
        proofUntil: new Date(Date.now() + 60000),
      },
    });
    await expect(
      service.activate(owner, verified.id, 1, randomUUID(), randomUUID()),
    ).resolves.toMatchObject({ state: 'ACTIVE' });
    await expect(
      service.activate(admin, another.id, 1, randomUUID(), randomUUID()),
    ).resolves.toMatchObject({ state: 'ACTIVE' });
    const edited = await service.change(admin, item.id, 2, { intervalSec: 180 }, randomUUID());
    expect(edited).toMatchObject({ state: 'ACTIVE', verified: false, proofUntil: null });
    const changed = await service.change(
      admin,
      item.id,
      3,
      { url: 'https://another.example.com/' },
      randomUUID(),
    );
    expect(changed).toMatchObject({ state: 'DRAFT', nextDueAt: null, verified: false });
    expect((await request('/dashboard', subject)).data.monitors).toHaveLength(11);
    await sql.account.update({ where: { id: admin.id }, data: { role: 'owner' } });
    await planChecks(sql, new Date());
    expect((await request('/monitors/' + another.id, subject)).data.state).toBe('PAUSED');
    expect((await request(list, subject, 'POST', draft)).code).toBe('MONITOR_LIMIT');
    expect((await action('check', 4)).code).toBe('PROOF_REQUIRED');
    expect((await action('activate', 4)).code).toBe('PROOF_REQUIRED');
    await expect(
      sql.monitor.update({
        where: { id: item.id },
        data: { state: 'ACTIVE', nextDueAt: new Date() },
      }),
    ).rejects.toThrow(/Active monitor requires host verification/);
  } finally {
    await erase(subject, appId);
    await erase(regular, otherApp);
  }
});

test('admin checks honor revocation before activation, execution and finalization', async () => {
  const subject = prefix + '_role_changes';
  const account = await sql.account.create({ data: { clerkSubject: subject, role: 'admin' } });
  const appId = (await request('/apps', subject, 'POST', input)).data.id;
  const setRole = (role) => sql.account.update({ where: { id: account.id }, data: { role } });
  const service = new MonitorService(sql, network);
  try {
    const { id } = await service.create(account, appId, draft, randomUUID(), randomUUID());
    const activate = (version) =>
      service.activate(account, id, version, randomUUID(), randomUUID());
    network.validate.mockImplementationOnce(async () => {
      await setRole('owner');
    });
    await expect(activate(1)).rejects.toMatchObject({ code: 'PROOF_REQUIRED' });
    await setRole('admin');
    const active = await activate(1);
    const clock = () => new Date(active.nextDueAt);
    async function schedule(scheduledAt) {
      await planChecks(sql, scheduledAt);
      const job = await sql.checkJob.findUniqueOrThrow({
        where: { monitorId_scheduledAt: { monitorId: id, scheduledAt } },
      });
      return job.id;
    }
    const job = await schedule(clock());
    const transport = { get: vi.fn(async () => ({ status: 200, body: '{"db":{"ready":true}}' })) };
    await runCheck(sql, job, transport, clock);
    expect(transport.get).toHaveBeenCalledOnce();
    expect((await sql.checkJob.findUniqueOrThrow({ where: { id: job } })).outcome).toBe('PASS');
    const next = () => new Date(clock().getTime() + draft.intervalSec * 1000);
    const pending = await schedule(next());
    const lease = await claimCheck(sql, pending, next);
    await setRole('owner');
    await finishCheck(
      sql,
      pending,
      lease.token,
      { outcome: 'PASS', status: 200, reason: 'PASS', durationMs: 10 },
      next,
    );
    expect((await sql.checkJob.findUniqueOrThrow({ where: { id: pending } })).state).toBe(
      'CANCELLED',
    );
    expect((await service.get(account, id)).state).toBe('PAUSED');
    await setRole('admin');
    const resumed = await activate(3);
    const later = () => new Date(next().getTime() + draft.intervalSec * 1000);
    await sql.monitor.update({ where: { id }, data: { nextDueAt: later() } });
    expect(resumed.state).toBe('ACTIVE');
    const queued = await schedule(later());
    await sql.account.update({ where: { id: account.id }, data: { disabledAt: new Date() } });
    await runCheck(sql, queued, transport, later);
    expect(transport.get).toHaveBeenCalledOnce();
    expect((await sql.checkJob.findUniqueOrThrow({ where: { id: queued } })).state).toBe(
      'CANCELLED',
    );
    expect((await request('/me', subject)).code).toBe('ACCOUNT_DISABLED');
  } finally {
    await sql.account.update({ where: { id: account.id }, data: { disabledAt: null } });
    await erase(subject, appId);
  }
});

test('liveness, schema readiness, dependency outage and shutdown', async () => {
  expect(await (await fetch(base + '/livez')).json()).toEqual({ live: true });
  expect(await (await fetch(base + '/readyz')).json()).toEqual({ ready: true });
  const ready = db.ready;
  db.ready = async () => {
    throw new Error('sensitive details');
  };
  expect((await (await fetch(base + '/readyz')).json()).error.code).toBe('DEPENDENCY_UNAVAILABLE');
  db.ready = ready;
  instance.stop();
  expect((await (await fetch(base + '/livez')).json()).error.code).toBe('PROCESS_STOPPING');
});
