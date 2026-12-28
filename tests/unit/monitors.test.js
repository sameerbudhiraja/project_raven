import { evaluateResponse } from '../../shared/evaluate-response.js';
import { expect, test } from 'vitest';
import {
  assertion,
  createMonitor,
  updateMonitor,
  targetUrl,
} from '../../shared/schemas/monitor.schema.js';

test('normalizes default ports, hostnames and paths without making requests', () => {
  expect(targetUrl.parse('HTTPS://API.Example.com:443/health')).toBe(
    'https://api.example.com/health',
  );
  expect(targetUrl.parse('http://service.example.org:80')).toBe('http://service.example.org/');
});

test.each([
  'file:///tmp/test',
  'https://localhost',
  'http://service.local',
  'https://db.internal',
  'http://127.1',
  'http://2130706433',
  'https://[::1]',
  'https://192.0.2.1/',
  'https://user@example.com',
  'https://@example.com',
  'https://example.com?',
  'https://example.com#',
  'https://example.com:8443',
  'http://example.com:443',
  'https:////example.com',
  'https://a..com',
  'https://-service.example.org',
  'https://api.example.com./',
  'https://example.com/with space',
  'https://example.com/' + 'x'.repeat(2048),
  'https://example.com/' + '界'.repeat(500),
])('rejects unsupported monitor target %s', (url) => {
  expect(targetUrl.safeParse(url).success).toBe(false);
});

test.each([60, 180, 300, 600, 900])('supports %i-second monitor intervals', (intervalSec) => {
  const draft = { url: 'https://api.example.com/', intervalSec, expectedStatus: 200 };
  expect(createMonitor.parse(draft)).toEqual(draft);
  expect(updateMonitor.parse({ intervalSec })).toEqual({ intervalSec });
});

test('strict draft and partial edit contracts', () => {
  const valid = { url: 'https://api.example.com', intervalSec: 600, expectedStatus: 200 };
  for (const field of [
    { expectedStatus: 600 },
    { expectedStatus: 199 },
    { expectedStatus: 201.1 },
    { intervalSec: 120 },
    { method: 'POST' },
    { state: 'ACTIVE' },
    { assertion: null },
  ]) {
    expect(createMonitor.safeParse({ ...valid, ...field }).success).toBe(false);
  }
  expect(updateMonitor.safeParse({}).success).toBe(false);
  expect(updateMonitor.safeParse({ version: 5 }).success).toBe(false);
  expect(updateMonitor.parse({ assertion: null })).toEqual({ assertion: null });
});

test('assertions allow a scalar at a bounded object path', () => {
  for (const equals of [true, false, 0, 0.5, 'ready', 'false']) {
    const rule = { path: 'service.db_2.ready', equals };
    expect(assertion.parse(rule)).toEqual(rule);
  }
  for (const path of [
    '',
    'a.b.c.d.e.f',
    'a[0]',
    'a.0',
    '__proto__',
    'root.prototype',
    'a.constructor.name',
    'a..b',
    'eval()',
  ]) {
    expect(assertion.safeParse({ path, equals: true }).success).toBe(false);
  }
  for (const equals of [null, {}, [], NaN, Infinity, 'x'.repeat(129), '\0', '\ud800']) {
    expect(assertion.safeParse({ path: 'ok', equals }).success).toBe(false);
  }
});

test('response evaluation checks status first and ignores unused bodies', () => {
  expect(evaluateResponse({ expectedStatus: 204 }, 204, '')).toBe('PASS');
  expect(evaluateResponse({ expectedStatus: 200 }, 302, '')).toBe('STATUS');
});

test('JSON equality is typed, bounded and traverses only own object fields', () => {
  const check = (body, path = 'db.ready') =>
    evaluateResponse({ expectedStatus: 200, assertion: { path, equals: false } }, 200, body);
  expect(check('{"db":{"ready":false}}')).toBe('PASS');
  expect(check('{"db":{"ready":"false"}}')).toBe('MISMATCH');
  expect(check('{"db":{"ready":0}}')).toBe('MISMATCH');
  expect(check('{"db":null}')).toBe('MISSING_FIELD');
  expect(check('{"db":[]}', 'db.length')).toBe('MISSING_FIELD');
  expect(check('{}', 'toString')).toBe('MISSING_FIELD');
  expect(check('{')).toBe('INVALID_JSON');
  expect(check('界'.repeat(22000))).toBe('BODY_TOO_LARGE');
});
