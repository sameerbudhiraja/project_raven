export function recordAudit(tx, { ownerId, appId }, action, requestId, resource = appId) {
  return tx.auditEvent.create({
    data: { actor: ownerId, appId, resource, action, result: 'success', requestId },
  });
}
