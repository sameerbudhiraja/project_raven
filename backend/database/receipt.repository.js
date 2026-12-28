export async function findReceipt(tx, key, now) {
  await tx.idempotency.deleteMany({ where: { ownerId: key.ownerId, expiresAt: { lte: now } } });
  return tx.idempotency.findUnique({ where: { ownerId_route_key: key } });
}

export async function saveReceipt(tx, data) {
  await tx.idempotency.create({ data });
}
