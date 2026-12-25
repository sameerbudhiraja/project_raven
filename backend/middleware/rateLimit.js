import { ApiError } from '../utils/apiError.js';
import { minuteMs } from '../utils/time.js';

const readLimit = 120;
const writeLimit = 30;

function retryAfterSeconds(counter, limit, estimatedCount, elapsedMs) {
  const { currentCount, previousCount } = counter;
  // A full window must roll over before its requests begin to age out.
  const waitMs =
    currentCount >= limit
      ? minuteMs - elapsedMs + (1 / currentCount) * minuteMs
      : ((estimatedCount + 1 - limit) / previousCount) * minuteMs;
  return Math.max(1, Math.ceil(waitMs / 1000));
}

export function rateLimit() {
  const counters = new Map();

  return (req, res, next) => {
    const now = Date.now();
    const isRead = req.method === 'GET';
    const limit = isRead ? readLimit : writeLimit;
    const key = res.locals.principal.id + (isRead ? ':read' : ':write');
    const windowStart = Math.floor(now / minuteMs) * minuteMs;
    let counter = counters.get(key);
    if (!counter) {
      counter = {
        windowStart,
        previousCount: 0,
        currentCount: 0,
      };
      counters.set(key, counter);
    }

    if (windowStart > counter.windowStart) {
      const elapsedWindows = (windowStart - counter.windowStart) / minuteMs;
      counter.previousCount = elapsedWindows === 1 ? counter.currentCount : 0;
      counter.currentCount = 0;
      counter.windowStart = windowStart;
    }

    const elapsedMs = now - counter.windowStart;
    const weight = 1 - elapsedMs / minuteMs;
    const estimatedCount = counter.previousCount * weight + counter.currentCount;
    if (estimatedCount + 1 > limit) {
      const seconds = retryAfterSeconds(counter, limit, estimatedCount, elapsedMs);
      res.set('Retry-After', String(seconds));
      throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.');
    }

    counter.currentCount++;
    next();
  };
}
