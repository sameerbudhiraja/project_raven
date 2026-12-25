import { expect, test } from 'vitest';
import { publicAddress, chooseAddress, outbound } from '../../backend/probes/network.js';

test('reject special-purpose, local, metadata and mixed destination records', () => {
  const v4 = '93.184.216.34';
  const v6 = '2606:4700:4700::1111';
  expect(chooseAddress([v4, v6])).toBe(v4);
  expect(() => chooseAddress([])).toThrow();
  for (const address of [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '192.168.0.1',
    '169.254.169.254',
    '168.63.129.16',
    '100.64.0.1',
    '192.0.2.1',
    '224.1.1.1',
    '::1',
    '::',
    'fc00::1',
    'fe80::2',
    '::ffff:127.0.0.1',
    '::ffff:93.184.216.34',
    '64:ff9b::1',
    '2001:db8::1',
    '2002::1',
    '3fff::1',
    'abc',
  ]) {
    expect(publicAddress(address), address).toBe(false);
    expect(() => chooseAddress([v4, address])).toThrow();
    expect(
      outbound.safeParse({ url: 'https://api.example.com', address, limit: 1024 }).success,
    ).toBe(false);
  }
});
