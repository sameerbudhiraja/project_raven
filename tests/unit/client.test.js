import { afterEach, expect, test, vi } from 'vitest';
import { client } from '../../frontend/src/api/client.js';

const api = client(async () => 'fixture-session');

afterEach(() => vi.unstubAllGlobals());

test('an expired session stops the request before it leaves the browser', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const expiredSession = client(async () => null);
  await expect(expiredSession.me()).rejects.toThrow('Session expired');
  expect(fetch).not.toHaveBeenCalled();
});

test('archiving sends the quoted version and accepts an empty 204 response', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  await api.archiveMonitor('monitor_1', 7);
  expect(fetch).toHaveBeenCalledWith('/api/v1/monitors/monitor_1', {
    method: 'DELETE',
    cache: 'no-store',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer fixture-session',
      Accept: 'application/json',
      'If-Match': '"7"',
    },
    body: undefined,
  });
});

test('the client includes the request ID for a valid API error', async () => {
  const error = { code: 'NOT_FOUND', message: 'Application not found.', requestId: 'request_1' };
  vi.stubGlobal('fetch', async () => Response.json({ error }, { status: 404 }));
  await expect(api.get('missing')).rejects.toThrow('Application not found. (Request request_1)');
});

test('a malformed upstream error is not displayed to the user', async () => {
  vi.stubGlobal('fetch', async () => new Response('<html>private details</html>', { status: 502 }));
  await expect(api.me()).rejects.toMatchObject({
    message: 'Could not reach Raven. Please try again.',
    cause: expect.any(SyntaxError),
  });
});

test('a successful HTTP response still requires a valid principal', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ id: 'owner', role: 'owner' }));
  await expect(api.me()).rejects.toMatchObject({ name: 'ZodError' });
});
