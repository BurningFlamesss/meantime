import { createHmac } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";

/**
 * Fixed-window limiter. Every request is counted in process, which always
 * applies: Redis is optional in this deployment, and a limiter that fails
 * open when Redis is down is worse than one that at least blunts brute force
 * and accidental loops. When Redis is reachable the same window is also
 * counted there, so several API instances share one limit; a request is
 * refused when either count is over.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

function prune(now: number): void {
  if (buckets.size <= MAX_BUCKETS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  // Still oversized: drop the oldest inserts until we are back under the cap.
  for (const key of buckets.keys()) {
    if (buckets.size <= MAX_BUCKETS) break;
    buckets.delete(key);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
  /** Configured ceiling for this scope/window. */
  limit: number;
  /** Requests left in the current window (0 once exhausted). */
  remaining: number;
  /** Epoch ms when the window resets. */
  resetAt: number;
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): RateLimitResult {
  prune(now);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });
    return { allowed: true, retryAfterSec: 0, limit, remaining: Math.max(0, limit - 1), resetAt };
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      limit,
      remaining: 0,
      resetAt: bucket.resetAt,
    };
  }
  return {
    allowed: true,
    retryAfterSec: 0,
    limit,
    remaining: Math.max(0, limit - bucket.count),
    resetAt: bucket.resetAt,
  };
}

interface SharedStore {
  redis: Redis;
  /** Keys in Redis are HMACs of scope and subject: never a raw IP. */
  salt: string;
}

let shared: SharedStore | null = null;
/** A shared count slower than this falls back to the in-process one. */
const SHARED_TIMEOUT_MS = 150;

export function useSharedRateLimitStore(redis: Redis, salt: string): void {
  shared = { redis, salt };
}

async function sharedCount(key: string, windowMs: number, now: number): Promise<number | null> {
  const store = shared;
  if (!store) return null;
  if (store.redis.status === "wait") {
    // lazyConnect: start the connection, count in process until it is ready.
    store.redis.connect().catch(() => {});
    return null;
  }
  if (store.redis.status !== "ready") return null;
  const windowIndex = Math.floor(now / windowMs);
  const digest = createHmac("sha256", store.salt).update(key).digest("base64url").slice(0, 32);
  const redisKey = `rl:${digest}:${windowIndex}`;
  let timer: NodeJS.Timeout | undefined;
  try {
    const counted = store.redis.multi().incr(redisKey).pexpire(redisKey, windowMs).exec();
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), SHARED_TIMEOUT_MS);
    });
    const result = await Promise.race([counted, timeout]);
    const first = result?.[0];
    if (!first || first[0] !== null || typeof first[1] !== "number") return null;
    return first[1];
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Apply a limit and reply 429 when exceeded. `subject` should be the
 * authenticated user id where one exists; otherwise the request IP is used as
 * an in-memory key only (it is never logged or stored).
 */
export async function rateLimit(
  req: FastifyRequest,
  reply: FastifyReply,
  scope: string,
  limit: number,
  windowMs: number,
  subject?: string,
): Promise<boolean> {
  const key = `${scope}:${subject ?? req.ip}`;
  const now = Date.now();
  const local = checkRateLimit(key, limit, windowMs, now);
  const count = await sharedCount(key, windowMs, now);
  let result = local;
  if (count !== null && count > limit && local.allowed) {
    const resetAt = (Math.floor(now / windowMs) + 1) * windowMs;
    result = {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((resetAt - now) / 1000)),
      limit,
      remaining: 0,
      resetAt,
    };
  } else if (count !== null && local.allowed) {
    result = { ...local, remaining: Math.min(local.remaining, Math.max(0, limit - count)) };
  }
  reply
    .header("x-ratelimit-limit", String(result.limit))
    .header("x-ratelimit-remaining", String(result.remaining))
    .header("x-ratelimit-reset", String(Math.ceil(result.resetAt / 1000)));
  if (result.allowed) return true;
  void reply
    .code(429)
    .header("retry-after", String(result.retryAfterSec))
    .send({ error: "rate_limited", retryAfterSec: result.retryAfterSec });
  return false;
}
