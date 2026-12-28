import { z } from 'zod';

export const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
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

export const nextCursor = z.string().max(512).nullable();
