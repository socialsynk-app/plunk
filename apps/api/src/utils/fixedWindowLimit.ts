import {redis} from '../database/redis.js';

/**
 * Fixed-window counter in Redis. Returns true when the call is allowed. Fails open on Redis
 * errors: a limiter outage must not take the page down.
 */
export async function allowHit(key: string, limit: number, windowSeconds = 60): Promise<boolean> {
  try {
    const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
    const k = `rl:fw:${key}:${bucket}`;
    const n = await redis.incr(k);
    if (n === 1) await redis.expire(k, windowSeconds + 1);
    return n <= limit;
  } catch {
    return true;
  }
}
