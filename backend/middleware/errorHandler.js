import { errorClass } from '../config/logger.js';
import { isDatabaseUnavailable } from '../database/connection.js';
import { ApiError } from '../utils/apiError.js';

function classify(error) {
  if (error instanceof ApiError) return error;
  if (error instanceof URIError) return new ApiError(422, 'INVALID_INPUT', 'Invalid request path.');
  if (error instanceof Error && 'type' in error) {
    if (error.type === 'entity.too.large')
      return new ApiError(413, 'TOO_LARGE', 'Request exceeds 16 KiB.');
    if (error.type === 'entity.parse.failed')
      return new ApiError(400, 'BAD_JSON', 'Malformed JSON.');
    if (error.type === 'charset.unsupported' || error.type === 'encoding.unsupported')
      return new ApiError(415, 'MEDIA_TYPE', 'Unsupported encoding.');
  }
  if (isDatabaseUnavailable(error))
    return new ApiError(503, 'UNAVAILABLE', 'Database unavailable.');
  return new ApiError(500, 'INTERNAL', 'Unexpected error.');
}

export function errorHandler(logger) {
  return (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const { status, code, message, field } = classify(error);
    if (status >= 500) {
      logger.error('request failed', {
        requestId: res.locals.requestId,
        code,
        errorClass: errorClass(error?.cause ?? error),
      });
    }
    if (status === 429 && !res.hasHeader('Retry-After')) res.set('Retry-After', '900');
    res.status(status).json({ error: { code, message, field, requestId: res.locals.requestId } });
  };
}
