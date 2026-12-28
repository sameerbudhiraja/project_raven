export async function provisionAccount(db, clerkSubject) {
  const select = { id: true, role: true, disabledAt: true };
  const where = { clerkSubject };
  const existing = await db.account.findUnique({ where, select });
  return existing ?? db.account.upsert({ where, select, create: where, update: where });
}

// row-level data base lock for prevent race conditions
export async function lockOwner(tx, ownerId) {
  await tx.$queryRaw`SELECT id FROM "Account" WHERE id = ${ownerId} FOR UPDATE`;
}
