import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';

const grpcIngestSchema = z.object({
  service: z.string().min(1).max(100),
  env: z.string().min(1).max(50),
  methods: z.array(z.object({
    fullMethod: z.string().min(1).max(500),
    requestType: z.string().min(1).max(200),
    responseType: z.string().min(1).max(200),
    requestSchema: z.string().max(50000).optional(),
    responseSchema: z.string().max(50000).optional(),
    capturedAt: z.string().datetime(),
  })).min(1).max(100),
});

/**
 * gRPC Support for FlowGuard
 * - Protocol Buffer schema tracking
 * - gRPC method monitoring
 * - Service definition management
 */
export async function grpcRoutes(fastify: FastifyInstance) {

  // ── Track gRPC Methods ─────────────────────────────────────────────────────
  fastify.post('/grpc/ingest', async (request, reply) => {
    const auth = await authenticateApiKey(request, reply, 'ingest');
    if (!auth) return;

    const parseResult = grpcIngestSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.errors.map(e => e.message).join(', ') },
      });
    }
    const { service, env, methods } = parseResult.data;

    for (const method of methods) {
      const parsed = parseGRPCMethod(method.fullMethod);

      await pool.query(
        `INSERT INTO grpc_methods
        (org_id, service_name, env, package, service_name as svc, method_name,
        request_type, response_type, request_schema, response_schema, captured_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (service_name, env, package, svc, method_name) DO UPDATE SET
        request_schema = EXCLUDED.request_schema,
        response_schema = EXCLUDED.response_schema,
        last_seen = now(),
        sample_count = grpc_methods.sample_count + 1`,
        [
          auth.orgId,
          service,
          env,
          parsed.package,
          parsed.service,
          parsed.method,
          method.requestType,
          method.responseType,
          method.requestSchema ? JSON.stringify(method.requestSchema) : null,
          method.responseSchema ? JSON.stringify(method.responseSchema) : null,
          method.capturedAt,
        ]
      );
    }

    reply.send({ accepted: methods.length });
  });

  // ── Get gRPC Service Definitions ───────────────────────────────────────────
  fastify.get('/services/:serviceId/grpc/definitions', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const definitionsResult = await pool.query(
      `SELECT DISTINCT
      package,
      service_name as svc,
      method_name,
      request_type,
      response_type,
      request_schema,
      response_schema,
      sample_count,
      last_seen
      FROM grpc_methods
      WHERE service_id = $1
      ORDER BY package, service_name, method_name`,
      [serviceId]
    );

    const protoFiles = generateProtoFiles(definitionsResult.rows);

    reply.send({
      serviceId,
      protoFiles,
      services: groupByService(definitionsResult.rows),
    });
  });

  // ── Export Proto File ──────────────────────────────────────────────────────
  fastify.get('/services/:serviceId/grpc/export', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { packageName } = request.query as { packageName?: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    let query = `SELECT * FROM grpc_methods WHERE service_id = $1`;
    const params: any[] = [serviceId];

    if (packageName) {
      query += ` AND package = $2`;
      params.push(packageName);
    }

    const methodsResult = await pool.query(query, params);
    const protoContent = generateProtoContent(methodsResult.rows);

    reply.type('text/plain').send(protoContent);
  });

  // ── Get gRPC Method Stats ──────────────────────────────────────────────────
  fastify.get('/services/:serviceId/grpc/stats', async (request, reply) => {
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
      package,
      service_name as svc,
      COUNT(*) as method_count,
      SUM(sample_count) as total_calls,
      MAX(last_seen) as last_seen
      FROM grpc_methods
      WHERE service_id = $1
      GROUP BY package, service_name
      ORDER BY total_calls DESC`,
      [serviceId]
    );

    reply.send({
      serviceId,
      byService: statsResult.rows,
    });
  });

  // ── Detect gRPC Breaking Changes ───────────────────────────────────────────
  fastify.get('/services/:serviceId/grpc/changes', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    // Compare current vs previous schemas
    const changesResult = await pool.query(
      `SELECT
      gm.package,
      gm.service_name as svc,
      gm.method_name,
      gm.request_type,
      gm.response_type,
      gm.request_schema,
      gm.response_schema
      FROM grpc_methods gm
      WHERE gm.service_id = $1`,
      [serviceId]
    );

    const changes = analyzeGRPCChanges(changesResult.rows);

    reply.send({
      serviceId,
      changes,
      hasBreakingChanges: changes.some((c: any) => c.severity === 'CRITICAL'),
    });
  });
}

/**
 * Parse gRPC full method name
 */
function parseGRPCMethod(fullMethod: string) {
  // Format: /package.Service/Method
  const match = fullMethod.match(/^\/?([\w.]+)\.(\w+)\/(\w+)$/);

  if (!match) {
    return { package: '', service: fullMethod, method: '' };
  }

  return {
    package: match[1],
    service: match[2],
    method: match[3],
  };
}

/**
 * Generate .proto file content from captured methods
 */
function generateProtoContent(methods: any[]): string {
  const packages = new Set(methods.map(m => m.package));
  let proto = '';

  for (const pkg of packages) {
    const pkgMethods = methods.filter(m => m.package === pkg);
    const services = groupByService(pkgMethods);

    proto += `syntax = "proto3";\n\n`;
    proto += `package ${pkg};\n\n`;

    for (const [serviceName, serviceMethods] of Object.entries(services)) {
      proto += `service ${serviceName} {\n`;

      for (const method of serviceMethods as any[]) {
        proto += `  rpc ${method.method_name}(${method.request_type}) returns (${method.response_type});\n`;
      }

      proto += `}\n\n`;
    }

    // Add message definitions (simplified)
    const messageTypes = new Set([
      ...methods.map(m => m.request_type),
      ...methods.map(m => m.response_type),
    ]);

    for (const msgType of messageTypes) {
      proto += `message ${msgType} {\n`;
      proto += `  // Fields inferred from captured traffic\n`;
      proto += `}\n\n`;
    }
  }

  return proto || '// No gRPC methods captured yet';
}

/**
 * Generate proto files structure
 */
function generateProtoFiles(methods: any[]) {
  const files: any[] = [];
  const packages = new Set(methods.map(m => m.package));

  for (const pkg of packages) {
    const pkgMethods = methods.filter(m => m.package === pkg);
    files.push({
      filename: `${pkg.replace(/\./g, '_')}.proto`,
      package: pkg,
      services: Object.keys(groupByService(pkgMethods)),
      methodCount: pkgMethods.length,
    });
  }

  return files;
}

function groupByService(methods: any[]) {
  return methods.reduce((acc, m) => {
    if (!acc[m.service_name]) {
      acc[m.service_name] = [];
    }
    acc[m.service_name].push(m);
    return acc;
  }, {} as Record<string, any[]>);
}

/**
 * Analyze gRPC schema changes
 */
function analyzeGRPCChanges(methods: any[]) {
  const changes: any[] = [];

  for (const method of methods) {
    // Check for type changes
    if (method.request_schema && method.response_schema) {
      const requestSchema = JSON.parse(method.request_schema);
      const responseSchema = JSON.parse(method.response_schema);

      // Analyze schema for breaking changes
      if (requestSchema.fields) {
        for (const field of requestSchema.fields) {
          if (field.removed) {
            changes.push({
              type: 'FIELD_REMOVED',
              method: `${method.package}.${method.service_name}/${method.method_name}`,
              field: field.name,
              severity: 'CRITICAL',
            });
          }
        }
      }
    }
  }

  return changes;
}
