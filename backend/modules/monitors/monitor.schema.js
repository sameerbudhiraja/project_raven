import { z } from 'zod';

export const pauseRequest = z.strictObject({ state: z.literal('PAUSED') });
export const versionTag = z
  .string()
  .regex(/^"[1-9]\d{0,9}"$/)
  .transform((value) => Number(value.slice(1, -1)))
  .pipe(z.int32());
