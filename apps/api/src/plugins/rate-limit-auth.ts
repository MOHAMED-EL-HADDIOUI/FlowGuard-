import type { FastifyRequest, FastifyReply } from 'fastify';
import { checkRateLimit } from './rate-limit.js';
import { AUTH_RATE_LIMIT_PER_IP, AUTH_RATE_LIMIT_WINDOW_SECONDS } from '../constants.js';

/**
 * Rate limit authentication attempts by IP address to prevent brute force attacks.
 * This should be called BEFORE API key validation to prevent enumeration attacks.
 *
 * @param request - Fastify request object
 * @param reply - Fastify reply object
 * @returns true if rate limit passed, false if exceeded (reply already sent)
 */
export async function rateLimitAuthAttempt(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<boolean> {
  // Extract IP address (handle proxies)
  const ip =
    (request.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    (request.headers['x-real-ip'] as string) ||
    request.ip ||
    'unknown';

  const rateKey = `auth:ip:${ip}`;
  const rateResult = await checkRateLimit(
    rateKey,
    AUTH_RATE_LIMIT_PER_IP,
    AUTH_RATE_LIMIT_WINDOW_SECONDS
  );

  reply.header('X-RateLimit-Limit', rateResult.limit);
  reply.header('X-RateLimit-Remaining', rateResult.remaining);
  reply.header('X-RateLimit-Reset', rateResult.resetAt);

  if (!rateResult.allowed) {
    reply.status(429).send({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many authentication attempts. Please try again later.',
        docs: 'https://docs.flowguard.dev/errors/RATE_LIMITED',
      },
    });
    return false;
  }

  return true;
}
