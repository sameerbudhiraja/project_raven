import { z } from 'zod';
import { id, nextCursor } from './common.schema.js';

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
  next: nextCursor,
});
