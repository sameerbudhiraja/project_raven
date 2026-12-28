import { generateKeyPairSync, sign } from 'node:crypto';
import { clerkSession } from '../../backend/modules/auth/clerk.js';

export const origin = 'http://127.0.0.1:5191';
const issuer = 'https://fixture.clerk.accounts.dev';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const verify = clerkSession(
  {
    origin,
    issuer,
    secretKey: 'sk_test_fixture',
    publishableKey: 'pk_test_' + Buffer.from('fixture.clerk.accounts.dev$').toString('base64'),
    audience: 'raven',
    jwtKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  },
  async (sub) => !sub.endsWith('_unverified'),
);

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}
export function token(sub, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'fixture', cat: 'cl_B7d4PD111AAA' });
  const body = encode({
    iss: issuer,
    sub,
    azp: origin,
    sid: 'sess_test',
    aud: 'raven',
    fva: [0, -1],
    iat: now,
    nbf: now - 1,
    exp: now + 300,
    ...overrides,
  });
  const input = header + '.' + body;
  return input + '.' + sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url');
}
