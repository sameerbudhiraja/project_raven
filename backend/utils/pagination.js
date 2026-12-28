import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError } from './apiError.js';
import { id } from '../../shared/schemas/common.schema.js';
import { z } from 'zod';

export function pageByCreation(rows, limit, formatItem) {
  const items = rows.slice(0, limit).map(formatItem);
  if (rows.length <= limit) return { items, next: null };
  const { createdAt, id } = rows[limit - 1];
  return { items, next: { createdAt, id } };
}

function invalidCursor(cause) {
  return new ApiError(400, 'BAD_CURSOR', 'Invalid page cursor.', undefined, { cause });
}

const payload = z.strictObject({ id, createdAt: z.iso.datetime() }); // cursor payload

export function cursors(secret, collection = 'apps') {
  function sign(ownerId, data) {
    return createHmac('sha256', secret)
      .update(`${collection}:v1:createdAt-desc:id-desc:${ownerId}:${data}`)
      .digest('base64url');
  }
  return {
    encode(ownerId, position) {
      const data = Buffer.from(JSON.stringify(position)).toString('base64url');
      return data + '.' + sign(ownerId, data);
    },
    decode(ownerId, value) {
      if (value === undefined) return;
      if (value.length > 512 || !/^[\w-]+\.[\w-]{43}$/.test(value)) throw invalidCursor();
      const [data, signature] = value.split('.');
      if (
        !data ||
        !signature ||
        !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(ownerId, data)))
      )
        throw invalidCursor();
      try {
        const { id, createdAt } = payload.parse(
          JSON.parse(Buffer.from(data, 'base64url').toString()),
        );
        return { id, createdAt: new Date(createdAt) };
      } catch (cause) {
        throw invalidCursor(cause);
      }
    },
  };
}

export function historyPage(rows, limit, dateField, codec, ownerId) {
  const items = rows.slice(0, limit);
  if (rows.length <= limit) return { items, next: null };
  const last = items.at(-1);
  const next = codec.encode(ownerId, { id: last.id, createdAt: last[dateField] });
  return { items, next };
}
