import { appParams, listQuery } from '../../../shared/schemas/common.schema.js';
import {
  createApplication,
  updateApplication,
} from '../../../shared/schemas/application.schema.js';
import { parse, parseIdempotencyKey } from '../../middleware/validation.js';

export async function listApplications(service, cursor, req, res) {
  const owner = res.locals.principal;
  const query = parse(listQuery, req.query);
  const { items, next } = await service.list(
    owner,
    query.limit,
    cursor.decode(owner.id, query.cursor),
  );
  res.json({ items, next: next ? cursor.encode(owner.id, next) : null });
}

export async function registerApplication(service, req, res) {
  const key = parseIdempotencyKey(req);
  const input = parse(createApplication, req.body);
  const { principal, requestId } = res.locals;
  const result = await service.create(principal, input, key, requestId);
  res.status(result.status).json(result.body);
}

export async function getApplication(service, req, res) {
  const { appId } = parse(appParams, req.params);
  res.json(await service.get(res.locals.principal, appId));
}

export async function eraseApplication(service, req, res) {
  const { appId } = parse(appParams, req.params);
  const { principal, recent, requestId } = res.locals;
  res
    .status(202)
    .json(await service.erase(principal, appId, req.get('X-Confirm-App'), recent, requestId));
}

export async function updatePreferences(service, req, res) {
  const { appId } = parse(appParams, req.params);
  const changes = parse(updateApplication, req.body);
  const { principal, requestId } = res.locals;
  const result = await service.updatePreferences(principal, appId, changes, requestId);
  res.json(result);
}
