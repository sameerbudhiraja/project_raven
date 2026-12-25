import { parsePublishableKey } from '@clerk/shared/keys';
import { z } from 'zod';

const origin = z
  .url()
  .refine((value) => URL.parse(value)?.origin === value && /^https?:/.test(value));

export const configSchema = z
  .object({
    PUBLIC_ORIGIN: origin,
    EGRESS_ORIGIN: origin.optional(),
    BIND_HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    CLERK_ISSUER: origin
      .refine((issuer) => issuer.startsWith('https://'))
      .or(z.literal(''))
      .optional(),
    CLERK_SECRET_KEY: z.string().regex(/^sk_(test|live)_\S+$/),
    CLERK_PUBLISHABLE_KEY: z.string().optional(),
    VITE_CLERK_PUBLISHABLE_KEY: z.string().optional(),
    CLERK_AUDIENCE: z
      .string()
      .trim()
      .optional()
      .transform((audience) => audience || undefined),
    CURSOR_SECRET: z.string().min(32),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  })
  .transform((env, ctx) => {
    const key = env.CLERK_PUBLISHABLE_KEY || env.VITE_CLERK_PUBLISHABLE_KEY;
    const parsed = parsePublishableKey(key);
    if (!key || !parsed || !z.regexes.domain.test(parsed.frontendApi)) {
      ctx.addIssue({
        code: 'custom',
        path: ['CLERK_PUBLISHABLE_KEY'],
        message: 'Provide a valid Clerk publishable key.',
      });
      return z.NEVER;
    }
    if (env.CLERK_SECRET_KEY.split('_')[1] !== key.split('_')[1]) {
      ctx.addIssue({
        code: 'custom',
        path: ['CLERK_SECRET_KEY'],
        message: 'Use Clerk keys from the same environment.',
      });
      return z.NEVER;
    }
    return {
      ...env,
      CLERK_PUBLISHABLE_KEY: key,
      // Pin the expected issuer to server configuration, independent of token claims.
      CLERK_ISSUER: env.CLERK_ISSUER || `https://${parsed.frontendApi}`,
    };
  });
