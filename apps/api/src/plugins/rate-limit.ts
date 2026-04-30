import { redis } from '../redis.js';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number; // Unix timestamp in seconds
}

/**
 * Sliding window rate limiter using Redis.
 * 
 * @param key - Unique identifier for the rate limit (e.g., 'ingest:org_123')
 * @param limit - Maximum number of requests allowed in the window
 * @param windowSeconds - Time window in seconds
 * @returns RateLimitResult with allowed status and headers
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowStart = now - windowSeconds * 1000;

  // Use Redis sorted set for sliding window
  // Member: timestamp, Score: timestamp
  const memberKey = `${key}:${now}`;

  // Use a Lua script for atomic operation
  const luaScript = `
    local key = KEYS[1]
    local windowStart = tonumber(ARGV[1])
    local limit = tonumber(ARGV[2])
    local windowSeconds = tonumber(ARGV[3])
    local now = tonumber(ARGV[4])
    
    -- Remove old entries outside the window
    redis.call('ZREMRANGEBYSCORE', key, '-inf', windowStart)
    
    -- Count current requests in window
    local count = redis.call('ZCARD', key)
    
    -- Check if under limit
    local allowed = 0
    if count < limit then
      -- Add new request
      redis.call('ZADD', key, now, now .. ':' .. math.random(1000000))
      allowed = 1
      count = count + 1
    end
    
    -- Set expiry on the key
    redis.call('EXPIRE', key, windowSeconds + 1)
    
    -- Calculate reset time (end of current window)
    local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
    local resetAt = now + (windowSeconds * 1000)
    if oldest[2] then
      resetAt = tonumber(oldest[2]) + (windowSeconds * 1000)
    end
    
    return {allowed, count, resetAt}
  `;

  try {
    const result = await redis.eval(
      luaScript,
      1,
      `ratelimit:${key}`,
      windowStart.toString(),
      limit.toString(),
      windowSeconds.toString(),
      now.toString(),
    ) as [number, number, number];

    const [allowed, count, resetAt] = result;

    return {
      allowed: allowed === 1,
      limit,
      remaining: Math.max(0, limit - count),
      resetAt: Math.floor(resetAt / 1000), // Convert to seconds
    };
  } catch (error) {
    // If Redis fails, allow the request (fail-open for rate limiting)
    console.error('[RateLimit] Redis error, failing open:', error);
    return {
      allowed: true,
      limit,
      remaining: limit,
      resetAt: Math.floor((now + windowSeconds * 1000) / 1000),
    };
  }
}

/**
 * Simple fixed window rate limiter (fallback if sliding window is too expensive).
 * Less accurate but faster.
 */
export async function checkRateLimitFixed(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const windowKey = `ratelimit:fixed:${key}:${Math.floor(Date.now() / (windowSeconds * 1000))}`;

  try {
    const count = await redis.incr(windowKey);
    
    if (count === 1) {
      // First request in window, set expiry
      await redis.expire(windowKey, windowSeconds + 1);
    }

    const ttl = await redis.ttl(windowKey);
    const resetAt = Math.floor(Date.now() / 1000) + Math.max(0, ttl);

    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetAt,
    };
  } catch (error) {
    // Fail open on Redis errors
    console.error('[RateLimit] Redis error, failing open:', error);
    return {
      allowed: true,
      limit,
      remaining: limit,
      resetAt: Math.floor(Date.now() / 1000) + windowSeconds,
    };
  }
}
