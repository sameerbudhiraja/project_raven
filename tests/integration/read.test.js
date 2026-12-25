import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import https from 'node:https';
import { expect, test, vi } from 'vitest';
import http from 'node:http';
import { once } from 'node:events';
import { outbound } from '../../backend/probes/network.js';
import { read } from '../../backend/probes/read.js';

test('controlled HTTP fixture checks the transport, redirect policy, header scope and byte cap', async () => {
  const requests = [];
  const fixture = http.createServer((req, res) => {
    requests.push(req);
    if (req.url === '/redirect') res.writeHead(302, { Location: '/followed' }).end();
    else if (req.url === '/large') {
      res.write('a'.repeat(800));
      res.end('b'.repeat(225));
    } else if (req.url === '/encoded') res.writeHead(200, { 'Content-Encoding': 'gzip' }).end();
    else res.end('{"ready":true}');
  });
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  const bound = fixture.address();
  if (!bound || typeof bound === 'string') throw new Error('Missing fixture port');
  const request = http.request;
  // Test-only substitution after policy validation. Real requests always reject loopback.
  const parse = outbound.parse.bind(outbound);
  vi.spyOn(outbound, 'parse').mockImplementation((value) => ({
    ...parse(value),
    address: '127.0.0.1',
  }));
  vi.spyOn(http, 'request').mockImplementation((options, callback) =>
    request({ ...options, port: bound.port }, callback),
  );
  const get = (path) =>
    read(
      { address: '93.184.216.34', url: 'http://api.example.com/' + path, limit: 1024 },
      AbortSignal.timeout(2000),
    );
  try {
    expect(await get('ready')).toEqual({ status: 200, body: '{"ready":true}' });
    expect(await get('redirect')).toMatchObject({ status: 302 });
    expect(await get('large')).toMatchObject({ error: 'BODY_TOO_LARGE', body: '' });
    expect(await get('encoded')).toMatchObject({ error: 'ENCODING', body: '' });
    expect(requests.map((r) => r.url)).toEqual(['/ready', '/redirect', '/large', '/encoded']);
    for (const req of requests) {
      expect(req.method).toBe('GET');
      expect(req.headers.host).toBe('api.example.com');
      expect(req.headers.authorization).toBeUndefined();
      expect(req.headers.cookie).toBeUndefined();
    }
  } finally {
    vi.restoreAllMocks();
    fixture.close();
  }
});

test('the pinned HTTPS connection checks the certificate for the original hostname', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'raven-tls-'));
  const path = join(dir, 'fixture.key');
  let fixture;
  try {
    const cert = execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=fixture.example.com',
        '-keyout',
        path,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    fixture = https.createServer({ key: readFileSync(path), cert }, (req, res) =>
      res.end(req.headers.host),
    );
    fixture.listen(0, '127.0.0.1');
    await once(fixture, 'listening');
    const bound = fixture.address();
    if (!bound || typeof bound === 'string') throw new Error('Missing fixture port');
    const request = https.request;
    const parse = outbound.parse.bind(outbound);
    vi.spyOn(outbound, 'parse').mockImplementation((value) => ({
      ...parse(value),
      address: '127.0.0.1',
    }));
    vi.spyOn(https, 'request').mockImplementation((options, callback) =>
      request({ ...options, ca: cert, port: bound.port }, callback),
    );
    const get = (host) =>
      read(
        {
          address: '93.184.216.34',
          url: 'https://' + host + '/.well-known/raven-verification',
          limit: 1024,
        },
        AbortSignal.timeout(3000),
      );
    expect(await get('fixture.example.com')).toEqual({ status: 200, body: 'fixture.example.com' });
    await expect(get('different.example.com')).rejects.toMatchObject({
      code: 'ERR_TLS_CERT_ALTNAME_INVALID',
    });
  } finally {
    vi.restoreAllMocks();
    fixture?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
