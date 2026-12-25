import { appParams, createApplication, listQuery, updateApplication } from '../../api-schemas.js';
import { cursors } from '../utils/pagination.js';
import { parse, parseIdempotencyKey } from '../middleware/validation.js';

export function applicationController(service, secret) {
  const cursor = cursors(secret);
  return {
    async list(req, res) {
      const owner = res.locals.principal;
      const query = parse(listQuery, req.query);
      const { items, next } = await service.list(
        owner,
        query.limit,
        cursor.decode(owner.id, query.cursor),
      );
      res.json({ items, next: next ? cursor.encode(owner.id, next) : null });
    },

    async create(req, res) {
      const key = parseIdempotencyKey(req);
      const input = parse(createApplication, req.body);
      const { principal, requestId } = res.locals;
      const result = await service.create(principal, input, key, requestId);
      res.status(result.status).json(result.body);
    },

    async get(req, res) {
      const { appId } = parse(appParams, req.params);
      res.json(await service.get(res.locals.principal, appId));
    },

    async erase(req, res) {
      const { appId } = parse(appParams, req.params);
      const { principal, recent, requestId } = res.locals;
      res
        .status(202)
        .json(await service.erase(principal, appId, req.get('X-Confirm-App'), recent, requestId));
    },

    async updatePreferences(req, res) {
      const { appId } = parse(appParams, req.params);
      const changes = parse(updateApplication, req.body);
      const { principal, requestId } = res.locals;
      const result = await service.updatePreferences(principal, appId, changes, requestId);
      res.json(result);
    },
  };
}
