import { expect, test, vi } from 'vitest';
import { errorHandler } from '../../backend/middleware/errorHandler.js';
import { ApiError } from '../../backend/utils/apiError.js';
import { AuthService, requireOwner } from '../../backend/modules/auth/auth.service.js';
import { createApplication, updateApplication } from '../../shared/schemas/application.schema.js';
import { token, verify } from '../fixtures/session.js';
import { configSchema } from '../../backend/config/env.js';
import { cursors } from '../../backend/utils/pagination.js';

test('a signed session maps only its subject and verified email flag', async () => {
  expect(await verify(token('user_a'))).toEqual({
    subject: 'user_a',
    emailVerified: true,
    recent: true,
  });
  expect(await verify(token('user_unverified'))).toEqual({
    subject: 'user_unverified',
    recent: true,
    emailVerified: false,
  });
});
test.each([
  { iss: 'https://other.example' },
  { azp: 'https://other.example' },
  { azp: null },
  { exp: 1 },
  { sid: null },
  { aud: 'other' },
  { sts: 'pending' },
])('rejects invalid session claims %j', async (claims) => {
  expect(await verify(token('user_a', claims))).toBeNull();
});
test('unauthenticated requests never provision accounts', async () => {
  const provision = vi.fn();
  await expect(new AuthService(verify, provision).authenticate('invalid')).rejects.toMatchObject({
    status: 401,
  });
  expect(provision).not.toHaveBeenCalled();
});
test('operators cannot own applications', () => {
  expect(() => requireOwner({ id: 'a', role: 'operator', emailVerified: true })).toThrow();
});
test('strict slugs and settings', () => {
  for (const serviceName of [
    '',
    '-api',
    'orders--api',
    'api-',
    'UPPER',
    'a'.repeat(65),
    'abc/xyz',
  ]) {
    expect(createApplication.safeParse({ serviceName, environment: 'staging' }).success).toBe(
      false,
    );
  }
  expect(updateApplication.safeParse({}).success).toBe(false);
  expect(updateApplication.safeParse({ emailEnabled: 'true' }).success).toBe(false);
});
test('cursor round trips for one owner only', () => {
  const codec = cursors('secret');
  const position = { id: 'a_1', createdAt: new Date() };
  const cursor = codec.encode('owner', position);
  expect(codec.decode('owner', cursor)).toEqual(position);
  expect(() => codec.decode('other', cursor)).toThrow();
  expect(() => codec.decode('owner', cursor + 'x')).toThrow();
});
const env = {
  PUBLIC_ORIGIN: 'http://localhost:5173',
  CLERK_SECRET_KEY: 'sk_test_example',
  CLERK_PUBLISHABLE_KEY: 'pk_test_' + Buffer.from('fixture.clerk.accounts.dev$').toString('base64'),
  DATABASE_URL: 'postgresql://localhost/db',
  CURSOR_SECRET: 'a'.repeat(32),
};

test('two Clerk keys configure the expected issuer without an audience', () => {
  const config = configSchema.parse(env);
  expect(config.CLERK_ISSUER).toBe('https://fixture.clerk.accounts.dev');
  expect(config.CLERK_AUDIENCE).toBeUndefined();
  expect(configSchema.parse({ ...env, CLERK_ISSUER: '' }).CLERK_ISSUER).toBe(config.CLERK_ISSUER);
});

test('legacy public key and explicit HTTPS issuer still work', () => {
  const config = configSchema.parse({
    ...env,
    CLERK_PUBLISHABLE_KEY: '',
    VITE_CLERK_PUBLISHABLE_KEY: env.CLERK_PUBLISHABLE_KEY,
    CLERK_ISSUER: 'https://clerk.example.com',
  });
  expect(config.CLERK_PUBLISHABLE_KEY).toBe(env.CLERK_PUBLISHABLE_KEY);
  expect(config.CLERK_ISSUER).toBe('https://clerk.example.com');
});

test('configuration fails closed on missing, invalid or mismatched keys and insecure issuer', () => {
  expect(configSchema.parse(env).BIND_HOST).toBe('127.0.0.1');
  expect(configSchema.parse({ ...env, BIND_HOST: '0.0.0.0' }).BIND_HOST).toBe('0.0.0.0');
  expect(configSchema.safeParse({ ...env, CLERK_SECRET_KEY: '' }).success).toBe(false);
  expect(configSchema.safeParse({ ...env, CLERK_SECRET_KEY: 'sk_live_example' }).success).toBe(
    false,
  );
  for (const key of [
    '',
    'pk_test_invalid',
    'pk_test_' + Buffer.from('bad.test/path$').toString('base64'),
  ]) {
    expect(configSchema.safeParse({ ...env, CLERK_PUBLISHABLE_KEY: key }).success).toBe(false);
  }
  expect(configSchema.safeParse({ ...env, CLERK_ISSUER: 'http://example.com' }).success).toBe(
    false,
  );
});

test('server failures log the error class once without exposing the original message', () => {
  const logger = { error: vi.fn() };
  const cause = new TypeError('sensitive provider details');
  const error = new ApiError(503, 'UNAVAILABLE', 'Identity provider unavailable.', undefined, {
    cause,
  });
  const response = {
    locals: { requestId: 'request_1' },
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  };
  errorHandler(logger)(error, {}, response, vi.fn());
  expect(logger.error).toHaveBeenCalledExactlyOnceWith('request failed', {
    requestId: 'request_1',
    code: 'UNAVAILABLE',
    errorClass: 'TypeError',
  });
  expect(response.status).toHaveBeenCalledWith(503);
  expect(response.json).toHaveBeenCalledWith({
    error: {
      code: 'UNAVAILABLE',
      message: 'Identity provider unavailable.',
      requestId: 'request_1',
    },
  });
  expect(error.cause).toBe(cause);
});
