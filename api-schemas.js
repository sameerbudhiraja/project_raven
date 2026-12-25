import { z } from 'zod';

export const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const principal = z.strictObject({
  id,
  role: z.enum(['owner', 'operator']),
  emailVerified: z.boolean(),
});
export const environment = z.enum(['development', 'staging', 'production']);
export const createApplication = z.strictObject({
  serviceName: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  environment,
});
export const preferences = z.strictObject({ aiEnabled: z.boolean(), emailEnabled: z.boolean() });
export const updateApplication = preferences
  .partial()
  .refine((value) => Object.keys(value).length > 0);
export const summary = createApplication.extend({ id });
export const application = summary.extend(preferences.shape);
export const receipt = preferences.extend({ id });
export const page = z.strictObject({
  items: z.array(summary),
  next: z.string().max(512).nullable(),
});
export const listQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^(?:[1-9][0-9]?|100)$/)
    .transform(Number)
    .default(25),
  cursor: z.string().optional(),
});
export const appParams = z.strictObject({ appId: id });
export const idempotencyKey = z.uuidv4().toLowerCase();
export const errorEnvelope = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    field: z.string().optional(),
    requestId: z.string(),
  }),
});

// Draft validation is deliberately offline. A host still needs proof and a
// connection-time address policy before Raven can make any request.
function normalizeTarget(value) {
  if (value.length > 2048 || /[\s\\?#\p{Cc}]/u.test(value)) return;
  const authority = /^https?:\/\/([^/]+)/i.exec(value)?.[1];
  if (!authority || /[@%]/.test(authority) || authority.endsWith(':')) return;
  const url = URL.parse(value);
  if (!url || url.port || url.href.length > 2048 || url.hostname.length > 253) return;
  const labels = url.hostname.split('.');
  if (
    labels.length < 2 ||
    labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
    !/^[a-z]{2,}$|^xn--/.test(labels.at(-1)) ||
    /\.(?:local|localhost|localdomain|internal|intranet|lan|home|corp|arpa|onion|test|invalid|example)$/.test(
      url.hostname,
    )
  )
    return;
  return url.href;
}

export const targetHelp =
  'Use a public HTTP or HTTPS URL on the default port, without credentials, query or fragment.';
export const targetUrl = z.string().transform((value, ctx) => {
  const url = normalizeTarget(value);
  if (url) return url;
  ctx.addIssue({ code: 'custom', message: targetHelp });
  return z.NEVER;
});

const assertionPath = z.string().refine((value) => {
  const fields = value.split('.');
  return (
    fields.length <= 5 &&
    fields.every(
      (field) =>
        /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(field) &&
        !['__proto__', 'constructor', 'prototype'].includes(field),
    )
  );
}, 'Use up to five simple field names separated by dots.');
export const assertion = z.strictObject({
  path: assertionPath,
  equals: z.union([
    z
      .string()
      .max(128)
      .refine((value) => !value.includes('\0') && !/\p{Cs}/u.test(value)),
    z.number(),
    z.boolean(),
  ]),
});
export const monitorIntervalsSec = [60, 180, 300, 600, 900];
export const createMonitor = z.strictObject({
  url: targetUrl,
  intervalSec: z.literal(monitorIntervalsSec),
  expectedStatus: z.int().min(200).max(599),
  assertion: assertion.optional(),
});
export const updateMonitor = createMonitor
  .partial()
  .extend({
    assertion: assertion.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const monitorParams = z.strictObject({ monitorId: id });
export const monitorQuery = listQuery.extend({
  state: z.enum(['DRAFT', 'PAUSED', 'ACTIVE', 'ARCHIVED']).optional(),
});
export const monitorReceipt = z.strictObject({
  id,
  state: z.literal('DRAFT'),
  version: z.literal(1),
});
export const monitor = createMonitor.extend({
  id,
  assertion: assertion.nullable(),
  state: z.enum(['DRAFT', 'ARCHIVED', 'ACTIVE', 'PAUSED']),
  version: z.int().positive(),
  verified: z.boolean(),
  proofUntil: z.iso.datetime().nullable(),
  health: z.enum(['UP', 'SUSPECT', 'DOWN']).nullable(),
  coverage: z.enum(['KNOWN', 'UNKNOWN']),
  incidentId: id.nullable(),
  nextDueAt: z.iso.datetime().nullable(),
  recovering: z.boolean(),
});
export const monitorPage = page.extend({ items: z.array(monitor) });

export const challengeInput = z.strictObject({ method: z.enum(['dns', 'http']) });
export const verificationInput = z.strictObject({ challengeId: id });
export const challenge = z.strictObject({
  id,
  location: z.string(),
  expiresAt: z.iso.datetime(),
  value: z.string().optional(),
});
export const verification = z.strictObject({
  verified: z.literal(true),
  version: z.int().positive(),
});
export const observation = z.strictObject({
  outcome: z.enum(['PASS', 'FAIL', 'UNKNOWN']),
  reason: z.enum([
    'PASS',
    'STATUS',
    'INVALID_JSON',
    'MISSING_FIELD',
    'MISMATCH',
    'BODY_TOO_LARGE',
    'UNAVAILABLE',
    'ENCODING',
  ]),
  status: z.int().nullable(),
  durationMs: z.int().nonnegative(),
});

export const activation = z.strictObject({
  state: z.literal('ACTIVE'),
  version: z.int(),
  nextDueAt: z.iso.datetime(),
});
const range = { from: z.iso.datetime().optional(), to: z.iso.datetime().optional() };
export const checksQuery = listQuery.extend(range);
export const seriesQuery = z.strictObject({ ...range, bucket: z.literal('hour').default('hour') });
export const incidentsQuery = listQuery.extend({
  ...range,
  monitorId: id.optional(),
  state: z.enum(['OPEN', 'RESOLVED']).optional(),
});
export const checksPage = page.extend({
  items: z.array(
    z.strictObject({
      id,
      scheduledAt: z.iso.datetime(),
      observedAt: z.iso.datetime(),
      version: z.int(),
      outcome: observation.shape.outcome,
      reason: z.string(),
      status: z.int().nullable(),
      durationMs: z.int().nullable(),
    }),
  ),
});
export const series = z.strictObject({
  items: z.array(
    z.strictObject({
      hour: z.iso.datetime(),
      pass: z.int(),
      fail: z.int(),
      unknown: z.int(),
      uptime: z.number().nullable(),
      coverage: z.number().nullable(),
      durationCount: z.int(),
      meanMs: z.number().nullable(),
      p95MsApprox: z.number().nullable(),
    }),
  ),
});
export const incidentPage = page.extend({
  items: z.array(
    z.strictObject({
      id,
      monitorId: id,
      state: z.enum(['OPEN', 'RESOLVED']),
      reason: z.string(),
      firstFailedAt: z.iso.datetime(),
      openedAt: z.iso.datetime(),
      recoveredAt: z.iso.datetime().nullable(),
      resolvedAt: z.iso.datetime().nullable(),
    }),
  ),
});
