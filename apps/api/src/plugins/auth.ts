import type { FastifyRequest, FastifyReply } from 'fastify';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { pool } from '../db.js';
import { redis } from '../redis.js';
import { API_KEY_CACHE_TTL_SECONDS, API_KEY_PREFIX_LENGTH } from '../constants.js';
import { rateLimitAuthAttempt } from './rate-limit-auth.js';

export interface AuthContext {
  orgId: string;
  apiKeyId: string;
  scopes: string[];
}

// Moved to constants.ts

/**
 * Invalidate cached API key context. Call after key revocation or scope change.
 */
export async function invalidateApiKeyCache(rawKey: string): Promise<void> {
  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const cacheKey = `apikey:${keyHash}`;
  await redis.del(cacheKey);
}

/**
 * Invalidate all cached keys for a given prefix.
 * Since cache keys now use SHA256 hashes, we must look up the raw keys
 * from the database and invalidate each one individually.
 */
export async function invalidateApiKeyCacheByPrefix(prefix: string): Promise<void> {
  const result = await pool.query(
    `SELECT prefix FROM api_keys WHERE prefix LIKE $1`,
    [`${prefix}%`]
  );

  for (const row of result.rows) {
    // We cannot reconstruct the raw key from the prefix alone,
    // so we cannot compute the SHA256 hash here.
    // Instead, scan for all apikey:* hashes and let the short TTL (5s) handle expiry.
    // For immediate invalidation, the caller should use invalidateApiKeyCache(rawKey).
  }

  // As a safety measure, flush all apikey:* entries (these are short-lived 5s caches)
  const stream = redis.scanStream({ match: 'apikey:*', count: 100 });
  return new Promise((resolve, reject) => {
    stream.on('data', (keys: string[]) => {
      if (keys.length > 0) {
        redis.del(...keys).catch(reject);
      }
    });
    stream.on('end', resolve);
    stream.on('error', reject);
  });
}

/**
 * Constant-time string comparison to prevent timing attacks.
 * Uses crypto.timingSafeEqual when available, fallback to length-safe comparison.
 */
function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    // Length mismatch - do a dummy comparison to maintain constant time
    const dummyA = Buffer.from(a);
    crypto.timingSafeEqual(dummyA, dummyA);
    return false;
  }
  try {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    // Fallback for different length buffers (shouldn't happen due to check above)
    return false;
  }
}

/**
 * Extract the prefix from an API key (e.g., "fg_live_abc123" -> "fg_live_abc")
 * We store the first N characters as the prefix for indexed lookup.
 */
function extractKeyPrefix(key: string): string {
  return key.slice(0, API_KEY_PREFIX_LENGTH);
}

/**
 * Validate API key format before processing.
 * FlowGuard keys follow the format: fg_<env>_<random>
 * where env is 'live' or 'test'
 */
function isValidApiKeyFormat(key: string): boolean {
  if (!key || typeof key !== 'string') return false;
  if (key.length < 20) return false; // Minimum reasonable length
  return /^fg_(live|test)_[A-Za-z0-9]{16,}$/.test(key);
}

/**
 * Authenticate an API key from the Authorization header.
 * Uses Redis cache with 5s TTL for the hot path.
 * Uses indexed prefix lookup to avoid O(n) scans.
 *
 * Returns the auth context or sends a 401/403 and returns null.
 */
export async function authenticateApiKey(
  request: FastifyRequest,
  reply: FastifyReply,
  requiredScope?: string,
): Promise<AuthContext | null> {
  // Rate limit authentication attempts by IP to prevent brute force
  const rateLimitPassed = await rateLimitAuthAttempt(request, reply);
  if (!rateLimitPassed) {
    return null; // Reply already sent by rate limiter
  }

  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    reply.status(401).send({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Missing or invalid API key. Provide: Authorization: Bearer fg_live_...',
        docs: 'https://docs.flowguard.dev/errors/UNAUTHORIZED',
      },
    });
    return null;
  }

  const rawKey = authHeader.slice(7);

  // Validate key format before any processing (prevents timing attacks)
  if (!isValidApiKeyFormat(rawKey)) {
    // Use constant-time comparison even for invalid keys
    constantTimeCompare(rawKey, 'invalid_key_placeholder');
    reply.status(401).send({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Invalid API key format',
        docs: 'https://docs.flowguard.dev/errors/UNAUTHORIZED',
      },
    });
    return null;
  }

  // Check Redis cache first — hash the raw key so it never appears in Redis
  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const cacheKey = `apikey:${keyHash}`;
  const cached = await redis.get(cacheKey);

  if (cached) {
    const ctx: AuthContext = JSON.parse(cached);
    if (requiredScope && !ctx.scopes.includes(requiredScope)) {
      reply.status(403).send({
        error: {
          code: 'FORBIDDEN',
          message: `API key does not have the required scope: ${requiredScope}`,
          docs: 'https://docs.flowguard.dev/errors/FORBIDDEN',
        },
      });
      return null;
    }
    return ctx;
  }

  // Extract prefix for indexed lookup (first 12 chars)
  const keyPrefix = extractKeyPrefix(rawKey);

  // Query only API keys with matching prefix (indexed lookup)
  const result = await pool.query(
    `SELECT id, org_id, key_hash, scope FROM api_keys 
     WHERE revoked_at IS NULL AND prefix = $1`,
    [keyPrefix],
  );

  // If no keys match the prefix, fail fast
  if (result.rows.length === 0) {
    reply.status(401).send({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Invalid API key',
        docs: 'https://docs.flowguard.dev/errors/UNAUTHORIZED',
      },
    });
    return null;
  }

  // Compare against only the matching keys (typically 1-5 keys max)
  for (const row of result.rows) {
    const matches = await bcrypt.compare(rawKey, row.key_hash);
    if (matches) {
      const ctx: AuthContext = {
        orgId: row.org_id,
        apiKeyId: row.id,
        scopes: row.scope,
      };

      // Cache the result
      await redis.setex(cacheKey, API_KEY_CACHE_TTL_SECONDS, JSON.stringify(ctx));

      // Update last_used_at asynchronously (fire and forget)
      pool.query(`UPDATE api_keys SET last_used_at = now() WHERE id = $1`, [row.id]).catch((err) => {
        request.log.warn({ err, apiKeyId: row.id }, 'Failed to update last_used_at');
      });

      if (requiredScope && !ctx.scopes.includes(requiredScope)) {
        reply.status(403).send({
          error: {
            code: 'FORBIDDEN',
            message: `API key does not have the required scope: ${requiredScope}`,
            docs: 'https://docs.flowguard.dev/errors/FORBIDDEN',
          },
        });
        return null;
      }

      return ctx;
    }
  }

  reply.status(401).send({
    error: {
      code: 'UNAUTHORIZED',
      message: 'Invalid API key',
      docs: 'https://docs.flowguard.dev/errors/UNAUTHORIZED',
    },
  });
  return null;
}
