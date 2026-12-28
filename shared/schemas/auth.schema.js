import { z } from 'zod';
import { id } from './common.schema.js';

export const principal = z.strictObject({
  id,
  role: z.enum(['owner', 'operator']),
  emailVerified: z.boolean(),
});
