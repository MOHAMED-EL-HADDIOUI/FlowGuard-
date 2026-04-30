import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticateApiKey } from '../plugins/auth.js';
import { checkRateLimit } from '../plugins/rate-limit.js';
import { stripPiiFromSchema } from '../plugins/pii.js';
import { pool } from '../db.js';
import { redis } from '../redis.js';
import { contractAnalysisQueue } from '../queues.js';
import { PLAN_LIMITS, type Plan } from '@flowguard/contracts';
import { nanoid } from 'nanoid';
import {
  MAX_SNAPSHOTS_PER_BATCH,
  INGEST_RATE_LIMIT_PER_ORG,
  INGEST_RATE_LIMIT_WINDOW_SECONDS,
  DEDUPLICATION_WINDOW_SECONDS,
} from '../constants.js';

// ─── Zod Validation ────────────────────────────────────────────────────────

const snapshotSchema = z.object({
  method: z.string(),
  path: z.string(),
  requestSchema: z
    .object({
      type: z.string(),
      properties: z.record(z.unknown()).optional(),
      required: z.array(z.string()).optional(),
    })
    .nullable()
    .optional(),
  responseSchema: z.record(
    z.object({
      type: z.string(),
      properties: z.record(z.unknown()).optional(),
      required: z.array(z.string()).optional(),
    }),
  ),
  capturedAt: z.string(),
  latencyMs: z.number().optional(),
});

const ingestBodySchema = z.object({
  service: z.string().min(1),
  env: z.string().min(1),
  sdkVersion: z.string().optional(),
  snapshots: z.array(snapshotSchema).min(1).max(MAX_SNAPSHOTS_PER_BATCH),
});

// ─── Dedup Helper ──────────────────────────────────────────────────────────

function computeSchemaHash(
  service: string,
  env: string,
  method: string,
  path: string,
  requestSchema: unknown,
  responseSchema: unknown,
): string {
  const data = JSON.stringify({ service, env, method, path, requestSchema, responseSchema });
  return createHash('sha256').update(data).digest('hex');
}

// ─── Route Registration ───────────────────────────────────────────────────

export async function ingestRoutes(fastify: FastifyInstance) {
  fastify.post('/ingest', async (request, reply) => {
    const requestId = `req_${nanoid(12)}`;

    // ── Authenticate ────────────────────────────────────────────────
    const auth = await authenticateApiKey(request, reply, 'ingest');
    if (!auth) return; // reply already sent

    // ── Rate Limit per org ──────────────────────────────────────────
    const rateResult = await checkRateLimit(
      `ingest:${auth.orgId}`,
      INGEST_RATE_LIMIT_PER_ORG,
      INGEST_RATE_LIMIT_WINDOW_SECONDS
    );

    reply.header('X-RateLimit-Limit', rateResult.limit);
    reply.header('X-RateLimit-Remaining', rateResult.remaining);
    reply.header('X-RateLimit-Reset', rateResult.resetAt);

    if (!rateResult.allowed) {
      return reply.status(429).send({
        error: {
          code: 'RATE_LIMITED',
          message: 'Rate limit exceeded. Try again later.',
          docs: 'https://docs.flowguard.dev/errors/RATE_LIMITED',
        },
      });
    }

    // ── Validate body ───────────────────────────────────────────────
    const parseResult = ingestBodySchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: {
          code: 'INVALID_PAYLOAD',
          message: `Validation error: ${parseResult.error.issues.map((i) => i.message).join(', ')}`,
          docs: 'https://docs.flowguard.dev/errors/INVALID_PAYLOAD',
        },
      });
    }

    const body = parseResult.data;

    // ── Quota Check ─────────────────────────────────────────────────
    const orgResult = await pool.query(
      `SELECT plan, request_count_current FROM organizations WHERE id = $1`,
      [auth.orgId],
    );
    if (orgResult.rows.length === 0) {
      return reply.status(401).send({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Organization not found',
          docs: 'https://docs.flowguard.dev/errors/UNAUTHORIZED',
        },
      });
    }

    const org = orgResult.rows[0];
    const planLimits = PLAN_LIMITS[org.plan as Plan];
    if (org.request_count_current + body.snapshots.length > planLimits.maxRequestsPerMonth) {
      return reply.status(429).send({
        error: {
          code: 'QUOTA_EXCEEDED',
          message: 'You have exceeded your monthly request quota.',
          docs: 'https://docs.flowguard.dev/errors/QUOTA_EXCEEDED',
        },
      });
    }

    // ── Process snapshots ───────────────────────────────────────────
    let accepted = 0;
    let dropped = 0;

    for (const snapshot of body.snapshots) {
      // PII re-scan (server-side safety net)
      const cleanRequestSchema = snapshot.requestSchema
        ? stripPiiFromSchema(snapshot.requestSchema as Record<string, unknown>)
        : null;

      const cleanResponseSchema: Record<string, unknown> = {};
      for (const [code, schema] of Object.entries(snapshot.responseSchema)) {
        cleanResponseSchema[code] = stripPiiFromSchema(schema as Record<string, unknown>);
      }

      // Dedup check (SHA256, 5-min Redis window)
      const schemaHash = computeSchemaHash(
        body.service,
        body.env,
        snapshot.method,
        snapshot.path,
        cleanRequestSchema,
        cleanResponseSchema,
      );

      const dedupKey = `dedup:${schemaHash}`;
      const isDuplicate = await redis.get(dedupKey);

      if (isDuplicate) {
        dropped++;
        continue;
      }

      // Mark as seen for deduplication window
      await redis.setex(dedupKey, DEDUPLICATION_WINDOW_SECONDS, '1');

      // Enqueue to BullMQ
      await contractAnalysisQueue.add('analyze', {
        orgId: auth.orgId,
        service: body.service,
        env: body.env,
        method: snapshot.method,
        path: snapshot.path,
        requestSchema: cleanRequestSchema,
        responseSchema: cleanResponseSchema,
        schemaHash,
        capturedAt: snapshot.capturedAt,
      });

      accepted++;
    }

    // Update request count
    await pool.query(
      `UPDATE organizations SET request_count_current = request_count_current + $1 WHERE id = $2`,
      [accepted, auth.orgId],
    );

    return reply.status(202).send({
      accepted,
      dropped,
      requestId,
    });
  });
}
