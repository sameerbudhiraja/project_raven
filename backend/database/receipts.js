export function receipts(db) {
  return {
    async lockOwner(ownerId) {
      await db.$queryRaw`SELECT id FROM "Account" WHERE id = ${ownerId} FOR UPDATE`;
    },
    async replay(key, now) {
      await db.idempotency.deleteMany({ where: { ownerId: key.ownerId, expiresAt: { lte: now } } });
      return db.idempotency.findUnique({ where: { ownerId_route_key: key } });
    },
    async remember(data) {
      await db.idempotency.create({ data });
    },
  };
}
