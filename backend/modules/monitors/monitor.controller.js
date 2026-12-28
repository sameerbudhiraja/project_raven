import { pauseRequest, versionTag } from './monitor.schema.js';
import { appParams } from '../../../shared/schemas/common.schema.js';
import {
  challengeInput,
  verificationInput,
  createMonitor,
  monitorParams,
  monitorQuery,
  updateMonitor,
  targetHelp,
} from '../../../shared/schemas/monitor.schema.js';
import { emptyObject, parse, parseIdempotencyKey } from '../../middleware/validation.js';
import { ApiError } from '../../utils/apiError.js';
import { cursors } from '../../utils/pagination.js';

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

export async function issueChallenge(verification, req, res) {
  const { method } = parse(challengeInput, req.body);
  res.status(201).json(await verification.issue(parseMonitorRequest(req, res), method));
}

export async function verifyHost(verification, req, res) {
  const { challengeId } = parse(verificationInput, req.body);
  res.json(await verification.verify(parseMonitorRequest(req, res), challengeId));
}

export async function activateMonitor(service, req, res) {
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
}

export async function runManualCheck(manualChecks, req, res) {
  parse(emptyObject, req.body);
  res.json(
    await manualChecks.check(parseMonitorRequest(req, res), parseVersion(req.get('If-Match'))),
  );
}

export async function listMonitors(service, cursorSecret, req, res) {
  const { appId } = parse(appParams, req.params);
  const { state, limit, cursor } = parse(monitorQuery, req.query);
  const owner = res.locals.principal;
  const codec = cursors(cursorSecret, 'monitors:' + appId + ':' + state);
  const { items, next } = await service.list(
    owner,
    appId,
    state,
    limit,
    codec.decode(owner.id, cursor),
  );
  res.json({ items, next: next ? codec.encode(owner.id, next) : null });
}

export async function saveDraft(service, req, res) {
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
}

export async function getMonitor(service, req, res) {
  const { monitorId } = parse(monitorParams, req.params);
  const result = await service.get(res.locals.principal, monitorId);
  res.set('ETag', JSON.stringify(String(result.version))).json(result);
}

export async function updateMonitorSettings(service, req, res) {
  const { monitorId } = parse(monitorParams, req.params);
  const { principal, requestId } = res.locals;
  const result = await service.change(
    principal,
    monitorId,
    parseVersion(req.get('If-Match')),
    pauseRequest.safeParse(req.body).success ? 'pause' : parseMonitorInput(updateMonitor, req.body),
    requestId,
  );
  res.set('ETag', JSON.stringify(String(result.version))).json(result);
}

export async function archiveMonitor(service, req, res) {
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
}
