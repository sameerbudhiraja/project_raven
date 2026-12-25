import { z } from 'zod';
import {
  appParams,
  challengeInput,
  verificationInput,
  createMonitor,
  monitorParams,
  monitorQuery,
  updateMonitor,
  targetHelp,
} from '../../api-schemas.js';
import { emptyObject, parse, parseIdempotencyKey } from '../middleware/validation.js';
import { ApiError } from '../utils/apiError.js';
import { cursors } from '../utils/pagination.js';

const pauseRequest = z.strictObject({ state: z.literal('PAUSED') });
const versionTag = z
  .string()
  .regex(/^"[1-9]\d{0,9}"$/)
  .transform((value) => Number(value.slice(1, -1)))
  .pipe(z.int32());

function parseVersion(header) {
  if (header === undefined)
    throw new ApiError(
      428,
      'VERSION_REQUIRED',
      'Supply the current version in If-Match.',
      'If-Match',
    );
  return parse(versionTag, header, 'If-Match');
}

function parseMonitorInput(schema, body) {
  try {
    return parse(schema, body);
  } catch (error) {
    if (error instanceof ApiError && error.field === 'url')
      throw new ApiError(422, 'UNSAFE_TARGET', targetHelp, 'url', { cause: error });
    throw error;
  }
}

function parseMonitorRequest(req, res) {
  return {
    id: parse(monitorParams, req.params).monitorId,
    user: res.locals.principal,
    requestId: res.locals.requestId,
    key: parseIdempotencyKey(req),
  };
}

export function monitorController(service, proofs, secret) {
  return {
    async issue(req, res) {
      const { method } = parse(challengeInput, req.body);
      res.status(201).json(await proofs.issue(parseMonitorRequest(req, res), method));
    },
    async verify(req, res) {
      const { challengeId } = parse(verificationInput, req.body);
      res.json(await proofs.verify(parseMonitorRequest(req, res), challengeId));
    },
    async activate(req, res) {
      parse(emptyObject, req.body);
      const request = parseMonitorRequest(req, res);
      res.json(
        await service.activate(
          request.user,
          request.id,
          parseVersion(req.get('If-Match')),
          request.key,
          request.requestId,
        ),
      );
    },
    async check(req, res) {
      parse(emptyObject, req.body);
      res.json(
        await proofs.check(parseMonitorRequest(req, res), parseVersion(req.get('If-Match'))),
      );
    },
    async list(req, res) {
      const { appId } = parse(appParams, req.params);
      const { state, limit, cursor } = parse(monitorQuery, req.query);
      const owner = res.locals.principal;
      const codec = cursors(secret, 'monitors:' + appId + ':' + state);
      const { items, next } = await service.list(
        owner,
        appId,
        state,
        limit,
        codec.decode(owner.id, cursor),
      );
      res.json({ items, next: next ? codec.encode(owner.id, next) : null });
    },
    async create(req, res) {
      const { appId } = parse(appParams, req.params);

      const key = parseIdempotencyKey(req);
      const { principal, requestId } = res.locals;
      const result = await service.create(
        principal,
        appId,
        parseMonitorInput(createMonitor, req.body),
        key,
        requestId,
      );
      res.status(201).json(result);
    },
    async get(req, res) {
      const { monitorId } = parse(monitorParams, req.params);
      const result = await service.get(res.locals.principal, monitorId);
      res.set('ETag', JSON.stringify(String(result.version))).json(result);
    },
    async update(req, res) {
      const { monitorId } = parse(monitorParams, req.params);
      const { principal, requestId } = res.locals;
      const result = await service.change(
        principal,
        monitorId,
        parseVersion(req.get('If-Match')),
        pauseRequest.safeParse(req.body).success
          ? 'pause'
          : parseMonitorInput(updateMonitor, req.body),
        requestId,
      );
      res.set('ETag', JSON.stringify(String(result.version))).json(result);
    },
    async archive(req, res) {
      const { monitorId } = parse(monitorParams, req.params);
      const { principal, requestId } = res.locals;
      await service.change(
        principal,
        monitorId,
        parseVersion(req.get('If-Match')),
        'archive',
        requestId,
      );
      res.status(204).end();
    },
  };
}
