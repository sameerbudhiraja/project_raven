import express from 'express';
import { z } from 'zod';
import { ApiError } from '../utils/apiError.js';
import { idempotencyKey } from '../../shared/schemas/common.schema.js';

const bodyLimitBytes = 16 * 1024;
export const emptyObject = z.strictObject({});

export function parseIdempotencyKey(req) {
  return parse(idempotencyKey, req.get('Idempotency-Key'), 'Idempotency-Key');
}

export const checkBodySize = (req, _res, next) => {
  if (Number(req.get('content-length')) > bodyLimitBytes)
    throw new ApiError(413, 'TOO_LARGE', 'Request exceeds 16 KiB.');
  next();
};

export function parse(schema, value, field) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const path = result.error.issues[0]?.path[0];
  const name = field ?? (typeof path === 'string' ? path : undefined);
  throw new ApiError(422, 'INVALID_INPUT', 'Check the request fields and try again.', name);
}

export const noQuery = (req, _res, next) => {
  parse(emptyObject, req.query);
  next();
};

export const noBody = (req, _res, next) => {
  if (req.get('transfer-encoding') || Number(req.get('content-length')) > 0)
    throw new ApiError(422, 'INVALID_INPUT', 'This request cannot have a body.');
  next();
};

const jsonOnly = (req, _res, next) => {
  if (!req.is('application/json')) throw new ApiError(415, 'MEDIA_TYPE', 'Use application/json.');
  next();
};

export const validateJsonRequest = [
  noQuery,
  jsonOnly,
  express.json({ limit: bodyLimitBytes, strict: false, inflate: false }),
];
