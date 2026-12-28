import { Resolver } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { z } from 'zod';
import { targetUrl } from '../../shared/schemas/monitor.schema.js';
import { ApiError } from '../utils/apiError.js';

const blockedAddresses = new BlockList();
for (const cidr of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.31.196.0/24',
  '192.52.193.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '192.175.48.0/24',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
  '168.63.129.16/32',
  '2001::/23',
  '2001:db8::/32',
  '2002::/16',
  '2620:4f:8000::/48',
  '3fff::/20',
]) {
  const [address, bits] = cidr.split('/');
  blockedAddresses.addSubnet(address, Number(bits), address.includes(':') ? 'ipv6' : 'ipv4');
}
const globalIpv6 = new BlockList();
globalIpv6.addSubnet('2000::', 3, 'ipv6');

export function publicAddress(address) {
  if (isIP(address) === 4) return !blockedAddresses.check(address, 'ipv4');
  return (
    isIP(address) === 6 &&
    !address.includes('%') &&
    globalIpv6.check(address, 'ipv6') &&
    !blockedAddresses.check(address, 'ipv6')
  );
}

export const outbound = z.strictObject({
  url: targetUrl,
  address: z.string().refine(publicAddress),
  limit: z.literal([1024, 65536]),
});
export const response = z.strictObject({
  status: z.int().min(100).max(599),
  body: z.string().max(65536),
  error: z.enum(['BODY_TOO_LARGE', 'ENCODING']).optional(),
});

export function unsafe() {
  return new ApiError(
    422,
    'UNSAFE_TARGET',
    'The endpoint does not resolve exclusively to public addresses.',
  );
}

export function chooseAddress(addresses) {
  if (!addresses.length || !addresses.every(publicAddress)) throw unsafe();
  return addresses[0];
}

async function withResolver(work) {
  const resolver = new Resolver({ timeout: 1500, tries: 1 });
  const timer = setTimeout(() => resolver.cancel(), 2500);
  try {
    return await work(resolver);
  } finally {
    clearTimeout(timer);
    resolver.cancel();
  }
}

async function getRecords(query) {
  try {
    return await query;
  } catch (error) {
    if (error.code === 'ENODATA') return [];
    throw error;
  }
}

export function network(egress) {
  async function resolveDestination(input) {
    if (!egress)
      throw new ApiError(503, 'UNAVAILABLE', 'Start the outbound service with Docker Compose.');
    const url = targetUrl.parse(input);
    const name = new URL(url).hostname + '.';
    const results = await withResolver((resolver) =>
      Promise.all([getRecords(resolver.resolve4(name)), getRecords(resolver.resolve6(name))]),
    );
    return { address: chooseAddress(results.flat()), url };
  }
  return {
    async validate(input) {
      await resolveDestination(input);
    },
    async txt(name) {
      try {
        const records = await withResolver((resolver) =>
          getRecords(resolver.resolveTxt(name + '.')),
        );
        return records.slice(0, 64).map((parts) => parts.join(''));
      } catch (error) {
        if (error.code === 'ENOTFOUND') return [];
        throw error;
      }
    },
    async get(input, limit) {
      if (!egress)
        throw new ApiError(
          503,
          'UNAVAILABLE',
          'Start the outbound service with Docker Compose to use HTTP checks.',
        );
      const signal = AbortSignal.timeout(10000);
      const { address, url } = await resolveDestination(input);
      const result = await fetch(egress + '/read', {
        method: 'POST',
        signal,
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, address, limit }),
      });
      if (result.status === 422) throw unsafe();
      if (!result.ok) throw new Error('Outbound read failed');
      return response.parse(await result.json());
    },
  };
}
