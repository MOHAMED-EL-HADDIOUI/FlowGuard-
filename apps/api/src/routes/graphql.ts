import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import crypto from 'node:crypto';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';

const graphqlIngestSchema = z.object({
  service: z.string().min(1).max(100),
  env: z.string().min(1).max(50),
  operations: z.array(z.object({
    query: z.string().min(1).max(10000),
    variables: z.record(z.any()).optional(),
    response: z.any(),
    capturedAt: z.string().datetime(),
  })).min(1).max(100),
});

/**
 * GraphQL Support for FlowGuard
 * - GraphQL schema introspection
 * - GraphQL operation tracking
 * - Schema stitching support
 */
export async function graphqlRoutes(fastify: FastifyInstance) {

  // ── Track GraphQL Operations ───────────────────────────────────────────────
  fastify.post('/graphql/ingest', async (request, reply) => {
    const auth = await authenticateApiKey(request, reply, 'ingest');
    if (!auth) return;

    const parseResult = graphqlIngestSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.errors.map(e => e.message).join(', ') },
      });
    }
    const { service, env, operations } = parseResult.data;

    // Parse and store GraphQL operations
    for (const op of operations) {
      const operationInfo = parseGraphQLOperation(op.query);

      await pool.query(
        `INSERT INTO graphql_operations
        (org_id, service, env, operation_type, operation_name, fields, query_hash, captured_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (query_hash) DO UPDATE SET
        last_seen = now(),
        sample_count = graphql_operations.sample_count + 1`,
        [
          auth.orgId,
          service,
          env,
          operationInfo.type,
          operationInfo.name,
          JSON.stringify(operationInfo.fields),
          operationInfo.hash,
          op.capturedAt,
        ]
      );
    }

    reply.send({ accepted: operations.length });
  });

  // ── Get GraphQL Schema ─────────────────────────────────────────────────────
  fastify.get('/services/:serviceId/graphql/schema', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    // Get captured GraphQL operations
    const operationsResult = await pool.query(
      `SELECT DISTINCT
      operation_type,
      operation_name,
      fields,
      sample_count,
      last_seen
      FROM graphql_operations
      WHERE service_id = $1
      ORDER BY operation_type, operation_name`,
      [serviceId]
    );

    // Generate inferred GraphQL schema
    const schema = generateGraphQLSchema(operationsResult.rows);

    reply.send({
      serviceId,
      schema,
      sdl: generateSDL(schema),
    });
  });

  // ── Get GraphQL Operation Stats ────────────────────────────────────────────
  fastify.get('/services/:serviceId/graphql/stats', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const statsResult = await pool.query(
      `SELECT
      operation_type,
      COUNT(*) as operation_count,
      AVG(sample_count) as avg_samples,
      MAX(last_seen) as last_seen
      FROM graphql_operations
      WHERE service_id = $1
      GROUP BY operation_type`,
      [serviceId]
    );

    const overfetchingResult = await pool.query(
      `SELECT
      operation_name,
      fields,
      sample_count
      FROM graphql_operations
      WHERE service_id = $1
      ORDER BY jsonb_array_length(fields) DESC
      LIMIT 10`,
      [serviceId]
    );

    reply.send({
      serviceId,
      byType: statsResult.rows,
      overfetching: overfetchingResult.rows.map((r: any) => ({
        operation: r.operation_name,
        fieldCount: r.fields.length,
        sampleCount: r.sample_count,
      })),
    });
  });

  // ── Detect GraphQL Breaking Changes ────────────────────────────────────────
  fastify.get('/services/:serviceId/graphql/changes', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { since } = request.query as { since?: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const changesResult = await pool.query(
      `SELECT
      go.operation_type,
      go.operation_name,
      go.fields,
      go.last_seen,
      LAG(go.fields) OVER (PARTITION BY go.operation_name ORDER BY go.last_seen) as prev_fields
      FROM graphql_operations go
      WHERE go.service_id = $1
      ${since ? "AND go.last_seen > $2" : ""}`,
      since ? [serviceId, since] : [serviceId]
    );

    const breakingChanges = detectGraphQLBreakingChanges(changesResult.rows);

    reply.send({
      serviceId,
      breakingChanges,
      hasBreakingChanges: breakingChanges.length > 0,
    });
  });

  // ── Export GraphQL Schema as SDL ───────────────────────────────────────────
  fastify.get('/services/:serviceId/graphql/export', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { format = 'sdl' } = request.query as { format?: 'sdl' | 'json' };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const operationsResult = await pool.query(
      `SELECT operation_type, operation_name, fields
      FROM graphql_operations
      WHERE service_id = $1`,
      [serviceId]
    );

    const schema = generateGraphQLSchema(operationsResult.rows);

    if (format === 'json') {
      reply.send(schema);
    } else {
      reply.type('text/plain').send(generateSDL(schema));
    }
  });
}

/**
 * Parse GraphQL operation to extract metadata
 */
function parseGraphQLOperation(query: string) {
  const typeMatch = query.match(/^\s*(query|mutation|subscription)\s*(\w+)?/i);
  const operationType = typeMatch?.[1]?.toLowerCase() || 'query';
  const operationName = typeMatch?.[2] || 'anonymous';

  // Extract field names (simplified)
  const fieldMatches = query.match(/\b([a-z][a-z0-9_]*)\s*[\(\{]/gi) || [];
  const fields = [...new Set(fieldMatches.map(f => f.replace(/[\(\{]/, '').toLowerCase()))];

  // Generate hash for deduplication
  const hash = crypto.createHash('sha256').update(query.trim()).digest('hex');

  return { type: operationType, name: operationName, fields, hash };
}

/**
 * Generate GraphQL schema from captured operations
 */
function generateGraphQLSchema(operations: any[]) {
  const schema: any = {
    query: {},
    mutation: {},
    subscription: {},
    types: {},
  };

  for (const op of operations) {
    const targetType = schema[op.operation_type] || schema.query;
    targetType[op.operation_name] = {
      fields: op.fields,
      sampleCount: op.sample_count,
      lastSeen: op.last_seen,
    };
  }

  return schema;
}

/**
 * Generate SDL from schema object
 */
function generateSDL(schema: any): string {
  let sdl = '';

  // Generate Query type
  if (Object.keys(schema.query).length > 0) {
    sdl += 'type Query {\n';
    for (const [name, def] of Object.entries(schema.query)) {
      sdl += `  ${name}: ${name.charAt(0).toUpperCase() + name.slice(1)}Response\n`;
    }
    sdl += '}\n\n';
  }

  // Generate Mutation type
  if (Object.keys(schema.mutation).length > 0) {
    sdl += 'type Mutation {\n';
    for (const [name, def] of Object.entries(schema.mutation)) {
      sdl += `  ${name}: ${name.charAt(0).toUpperCase() + name.slice(1)}Response\n`;
    }
    sdl += '}\n\n';
  }

  return sdl || '# No GraphQL operations captured yet';
}

/**
 * Detect breaking changes in GraphQL schema
 */
function detectGraphQLBreakingChanges(rows: any[]) {
  const changes: any[] = [];

  for (const row of rows) {
    if (!row.prev_fields) continue;

    const prevFields = new Set(row.prev_fields);
    const currentFields = new Set(row.fields);

    // Removed fields
    for (const field of prevFields) {
      if (!currentFields.has(field)) {
        changes.push({
          type: 'FIELD_REMOVED',
          operation: row.operation_name,
          operationType: row.operation_type,
          field,
          severity: 'CRITICAL',
          detectedAt: row.last_seen,
        });
      }
    }
  }

  return changes;
}
