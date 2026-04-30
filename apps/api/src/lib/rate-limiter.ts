import type { FastifyRequest, FastifyReply } from 'fastify';
import { redis } from '../redis.js';

interface RateLimitConfig {
  max: number; // Maximum requests
  window: number; // Time window in seconds
  keyPrefix?: string;
  skipSuccessfulRequests?: boolean;
}

/**
 * Rate limiting using Redis sliding window algorithm
 * More accurate than fixed window, prevents burst at window boundaries
 */
export class RateLimiter {
  private config: Required<RateLimitConfig>;

  constructor(config: RateLimitConfig) {
    this.config = {
      keyPrefix: 'ratelimit',
      skipSuccessfulRequests: false,
      ...config,
    };
  }

  /**
   * Check if request should be rate limited
   * Returns { allowed: boolean, remaining: number, resetAt: Date }
   */
  async check(key: string): Promise<{
    allowed: boolean;
    remaining: number;
    resetAt: Date;
    limit: number;
  }> {
    const redisKey = `${this.config.keyPrefix}:${key}`;
    const now = Date.now();
    const windowStart = now - this.config.window * 1000;

    try {
      // Use Lua script for atomic operations
      const result = await redis.eval(
        `
        local key = KEYS[1]
        local now = tonumber(ARGV[1])
        local window = tonumber(ARGV[2])
        local max = tonumber(ARGV[3])
        local windowStart = now - window

        -- Remove old entries outside the window
        redis.call('ZREMRANGEBYSCORE', key, 0, windowStart)

        -- Count current requests in window
        local current = redis.call('ZCARD', key)

        if current < max then
          -- Add new request
          redis.call('ZADD', key, now, now)
          redis.call('EXPIRE', key, window)
          return {1, max - current - 1}
        else
          return {0, 0}
        end
        `,
        1,
        redisKey,
        now,
        this.config.window,
        this.config.max
      ) as [number, number];

      const [allowed, remaining] = result;
      const resetAt = new Date(now + this.config.window * 1000);

      return {
        allowed: allowed === 1,
        remaining,
        resetAt,
        limit: this.config.max,
      };
    } catch (error) {
      // Fail open - allow request if Redis is down
      console.error('Rate limiter error:', error);
      return {
        allowed: true,
        remaining: this.config.max,
        resetAt: new Date(now + this.config.window * 1000),
        limit: this.config.max,
      };
    }
  }

  /**
   * Create Fastify middleware for rate limiting
   */
  middleware(getKey: (request: FastifyRequest) => string) {
    return async (request: FastifyRequest, reply: FastifyReply) => {
      const key = getKey(request);
      const result = await this.check(key);

      // Add rate limit headers
      reply.header('X-RateLimit-Limit', result.limit);
      reply.header('X-RateLimit-Remaining', result.remaining);
      reply.header('X-RateLimit-Reset', result.resetAt.toISOString());

      if (!result.allowed) {
        reply.status(429).send({
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests. Please try again later.',
          retryAfter: result.resetAt.toISOString(),
          docs: 'https://docs.flowguard.dev/errors/rate-limit',
        });
      }
    };
  }
}

/**
 * Pre-configured rate limiters for different endpoints
 */

// Ingest endpoint: 1000 requests per minute per API key
export const ingestRateLimiter = new RateLimiter({
  max: 1000,
  window: 60,
  keyPrefix: 'ratelimit:ingest',
});

// Auth endpoints: 5 attempts per minute per IP (prevent brute force)
export const authRateLimiter = new RateLimiter({
  max: 5,
  window: 60,
  keyPrefix: 'ratelimit:auth',
});

// Dashboard API: 100 requests per minute per user
export const dashboardRateLimiter = new RateLimiter({
  max: 100,
  window: 60,
  keyPrefix: 'ratelimit:dashboard',
});

// Webhook endpoints: 10 requests per minute per organization
export const webhookRateLimiter = new RateLimiter({
  max: 10,
  window: 60,
  keyPrefix: 'ratelimit:webhook',
});

/**
 * Helper to get client IP address (handles proxies)
 */
export function getClientIp(request: FastifyRequest): string {
  return (
    (request.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    (request.headers['x-real-ip'] as string) ||
    request.ip ||
    'unknown'
  );
}

/**
 * Helper to get API key from request
 */
export function getApiKey(request: FastifyRequest): string {
  const apiKey = request.headers['x-api-key'] as string;
  return apiKey?.substring(0, 12) || 'anonymous'; // Use prefix for grouping
}

/**
 * Helper to get user ID from request
 */
export function getUserId(request: FastifyRequest): string {
  return (request as any).user?.id || 'anonymous';
}

/**
 * Helper to get organization ID from request
 */
export function getOrgId(request: FastifyRequest): string {
  return (request as any).org?.id || 'anonymous';
}
