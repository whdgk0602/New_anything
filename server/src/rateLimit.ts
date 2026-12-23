import type { Request, RequestHandler } from 'express';
import { COPY } from '@idea/shared';
import { ApiError } from './errors';

/**
 * IP마다(key를 주면 그 값마다) windowMs 동안 max번까지만 허용한다(고정 창). 넘으면 429.
 * 서버 한 대짜리 무료 배포라 메모리에 센다. 서버가 재시작되면 초기화되지만, 무료 한도를 한 사람이 소진하는 것을 막기에는 충분하다.
 */
export function rateLimit(opts: { windowMs: number; max: number; key?: (req: Request) => string | null | undefined; now?: () => number }): RequestHandler {
  const { windowMs, max, key: keyOf, now = Date.now } = opts;
  const hits = new Map<string, { start: number; count: number }>();
  return (req, _res, next) => {
    const t = now();
    const key = keyOf?.(req) ?? req.ip ?? 'unknown';
    let entry = hits.get(key);
    if (!entry || t - entry.start >= windowMs) {
      // 창이 지난 기록은 새로 시작한다. 기록이 쌓이면 지난 것들을 한 번에 지워 메모리를 아낀다.
      if (hits.size > 10_000) for (const [k, v] of hits) if (t - v.start >= windowMs) hits.delete(k);
      entry = { start: t, count: 0 };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      next(new ApiError(429, 'RATE_LIMITED', COPY.rateLimited));
      return;
    }
    next();
  };
}
