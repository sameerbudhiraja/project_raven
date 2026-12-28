import { z } from 'zod';
import { id } from './common.schema.js';

export const principal = z.strictObject({
  id,
  role: z.enum(['owner', 'operator', 'admin']),
  emailVerified: z.boolean(),
});

export function canManageApplications(role) {
  return role === 'owner' || role === 'admin';
}
