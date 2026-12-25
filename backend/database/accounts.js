export function accounts(db) {
  return {
    async provision(clerkSubject) {
      const select = { id: true, role: true, disabledAt: true };
      const where = { clerkSubject };
      const existing = await db.account.findUnique({ where, select });
      return existing ?? db.account.upsert({ where, select, create: where, update: where });
    },
  };
}
