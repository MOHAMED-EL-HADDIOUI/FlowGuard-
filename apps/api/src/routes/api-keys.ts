import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { pool } from '../db.js';
import { authenticateClerk } from '../plugins/clerk-auth.js';
import { BCRYPT_ROUNDS, API_KEY_PREFIX_LENGTH } from '../constants.js';

const createApiKeySchema = z.object({
  name: z.string().min(1).max(100),
  scopes: z.array(z.enum(['ingest', 'read', 'admin'])).min(1),
});

const updateApiKeySchema = z.object({
  name: z.string().min(1).max(100).optional(),
  scopes: z.array(z.enum(['ingest', 'read', 'admin'])).min(1).optional(),
});

/**
 * Generate a secure API key with the format: fg_{env}_{random}
 */
function generateApiKey(env: 'live' | 'test'): string {
  const randomBytes = crypto.randomBytes(24);
  const randomPart = randomBytes.toString('base64url');
  return `fg_${env}_${randomPart}`;
}

/**
 * API Key Management Routes
 * Allows users to create, list, and revoke API keys via the dashboard
 */
export async function apiKeyRoutes(fastify: FastifyInstance) {
  // List API keys for the current organization
  fastify.get('/api-keys', async (request, reply) => {
    const user = await authenticateClerk(request, reply);
    if (!user) return;

    const orgId = user.orgs[0]?.id;
    if (!orgId) {
      return reply.status(400).send({
        error: { code: 'NO_ORGANIZATION', message: 'No organization selected' },
      });
    }

    const result = await pool.query(
      `SELECT id, name, prefix, scope, created_at, last_used_at, revoked_at
       FROM api_keys
       WHERE org_id = $1
       ORDER BY created_at DESC`,
      [orgId]
    );

    return reply.send({
      apiKeys: result.rows.map((row) => ({
        id: row.id,
        name: row.name,
        prefix: row.prefix,
        scopes: row.scope,
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at,
        revokedAt: row.revoked_at,
        isActive: !row.revoked_at,
      })),
    });
  });

  // Create a new API key
  fastify.post('/api-keys', async (request, reply) => {
    const user = await authenticateClerk(request, reply);
    if (!user) return;

    const orgId = user.orgs[0]?.id;
    if (!orgId) {
      return reply.status(400).send({
        error: { code: 'NO_ORGANIZATION', message: 'No organization selected' },
      });
    }

    const parseResult = createApiKeySchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: parseResult.error.issues.map((i) => i.message).join(', '),
        },
      });
    }

    const { name, scopes } = parseResult.data;

    // Generate API key (default to 'live' environment)
    const rawKey = generateApiKey('live');
    const prefix = rawKey.slice(0, API_KEY_PREFIX_LENGTH);
    const keyHash = await bcrypt.hash(rawKey, BCRYPT_ROUNDS);

    // Get user ID for created_by
    const userResult = await pool.query(
      `SELECT id FROM users WHERE clerk_id = $1`,
      [user.clerkId]
    );
    const userId = userResult.rows[0]?.id;

    // Insert API key
    const result = await pool.query(
      `INSERT INTO api_keys (org_id, name, key_hash, prefix, scope, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, created_at`,
      [orgId, name, keyHash, prefix, scopes, userId]
    );

    const apiKey = result.rows[0];

    return reply.status(201).send({
      apiKey: {
        id: apiKey.id,
        name,
        prefix,
        scopes,
        createdAt: apiKey.created_at,
        // IMPORTANT: Only return the raw key once, on creation
        key: rawKey,
      },
      warning: 'Save this key securely. It will not be shown again.',
    });
  });

  // Update API key (name or scopes)
  fastify.patch('/api-keys/:id', async (request, reply) => {
    const user = await authenticateClerk(request, reply);
    if (!user) return;

    const orgId = user.orgs[0]?.id;
    if (!orgId) {
      return reply.status(400).send({
        error: { code: 'NO_ORGANIZATION', message: 'No organization selected' },
      });
    }

    const { id } = request.params as { id: string };

    const parseResult = updateApiKeySchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: parseResult.error.issues.map((i) => i.message).join(', '),
        },
      });
    }

    const updates = parseResult.data;
    const setClauses: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (updates.name) {
      setClauses.push(`name = $${paramIndex++}`);
      values.push(updates.name);
    }

    if (updates.scopes) {
      setClauses.push(`scope = $${paramIndex++}`);
      values.push(updates.scopes);
    }

    if (setClauses.length === 0) {
      return reply.status(400).send({
        error: { code: 'NO_UPDATES', message: 'No fields to update' },
      });
    }

    values.push(id, orgId);

    const result = await pool.query(
      `UPDATE api_keys
       SET ${setClauses.join(', ')}
       WHERE id = $${paramIndex} AND org_id = $${paramIndex + 1} AND revoked_at IS NULL
       RETURNING id, name, prefix, scope, created_at, last_used_at`,
      values
    );

    if (result.rows.length === 0) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'API key not found or already revoked' },
      });
    }

    const apiKey = result.rows[0];

    return reply.send({
      apiKey: {
        id: apiKey.id,
        name: apiKey.name,
        prefix: apiKey.prefix,
        scopes: apiKey.scope,
        createdAt: apiKey.created_at,
        lastUsedAt: apiKey.last_used_at,
      },
    });
  });

  // Revoke an API key
  fastify.delete('/api-keys/:id', async (request, reply) => {
    const user = await authenticateClerk(request, reply);
    if (!user) return;

    const orgId = user.orgs[0]?.id;
    if (!orgId) {
      return reply.status(400).send({
        error: { code: 'NO_ORGANIZATION', message: 'No organization selected' },
      });
    }

    const { id } = request.params as { id: string };

    const result = await pool.query(
      `UPDATE api_keys
       SET revoked_at = now()
       WHERE id = $1 AND org_id = $2 AND revoked_at IS NULL
       RETURNING id`,
      [id, orgId]
    );

    if (result.rows.length === 0) {
      return reply.status(404).send({
        error: { code: 'NOT_FOUND', message: 'API key not found or already revoked' },
      });
    }

    // Invalidate cache for this key
    // Note: We can't reconstruct the raw key from the hash, so we rely on the short TTL (5s)
    // to naturally expire the cache entry

    return reply.status(204).send();
  });
}
