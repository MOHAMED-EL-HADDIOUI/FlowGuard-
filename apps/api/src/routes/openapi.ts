import type { FastifyInstance } from 'fastify';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';

/**
 * OpenAPI/Swagger Export API - Generate OpenAPI specs from captured contracts
 */
export async function openapiRoutes(fastify: FastifyInstance) {

  // ── Generate OpenAPI 3.0 Spec for a Service ────────────────────────────────
  fastify.get('/services/:serviceId/export/openapi', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { env = 'production' } = request.query as { env?: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    // Get service details
    const serviceResult = await pool.query(
      `SELECT s.*, o.slug as org_slug FROM services s
       JOIN organizations o ON s.org_id = o.id
       WHERE s.id = $1`,
      [serviceId]
    );

    if (serviceResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Service not found' }});
    }

    const service = serviceResult.rows[0];

    // Get environment
    const envResult = await pool.query(
      `SELECT id FROM environments WHERE service_id = $1 AND name = $2`,
      [serviceId, env]
    );

    if (envResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Environment not found' }});
    }

    const envId = envResult.rows[0].id;

    // Get all endpoints with their schemas
    const endpointsResult = await pool.query(
      `SELECT ep.id, ep.method, ep.path_pattern, ep.last_seen_at,
              sv.request_schema, sv.response_schema, sv.captured_at
       FROM endpoints ep
       LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id AND sv.is_canonical = true
       WHERE ep.env_id = $1
       ORDER BY ep.path_pattern, ep.method`,
      [envId]
    );

    // Build OpenAPI spec
    const openapiSpec = buildOpenApiSpec(service, endpointsResult.rows);

    const format = (request.query as any).format || 'json';
    
    if (format === 'yaml') {
      reply.header('Content-Type', 'application/yaml');
      reply.send(jsonToYaml(openapiSpec));
    } else {
      reply.header('Content-Type', 'application/json');
      reply.send(openapiSpec);
    }
  });

  // ── Generate OpenAPI Spec for Multiple Services ───────────────────────────
  fastify.get('/organizations/:orgId/export/openapi', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };
    const { services } = request.query as { services?: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the authenticated user belongs to this org
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    const serviceList = services ? services.split(',') : [];

    // Get all services for org
    const servicesResult = await pool.query(
      `SELECT id, name, language FROM services WHERE org_id = $1`,
      [orgId]
    );

    const servicesToExport = serviceList.length > 0
      ? servicesResult.rows.filter((s: any) => serviceList.includes(s.id))
      : servicesResult.rows;

    // Build aggregated OpenAPI spec
    const aggregatedSpec: any = {
      openapi: '3.0.0',
      info: {
        title: `${orgId} Services API`,
        version: '1.0.0',
        description: 'Aggregated OpenAPI specification for all services',
      },
      servers: [
        {
          url: 'https://api.flowguard.dev',
          description: 'FlowGuard Production',
        },
      ],
      paths: {},
      components: {
        schemas: {},
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
          },
        },
      },
      security: [{ bearerAuth: [] }],
    };

    for (const svc of servicesToExport) {
      // Get endpoints for each service
      const endpointsResult = await pool.query(
        `SELECT ep.id, ep.method, ep.path_pattern, ep.last_seen_at,
                sv.request_schema, sv.response_schema
         FROM endpoints ep
         JOIN environments ev ON ep.env_id = ev.id
         LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id AND sv.is_canonical = true
         WHERE ev.service_id = $1 AND ev.name = 'production'`,
        [svc.id]
      );

      // Merge paths into aggregated spec
      for (const ep of endpointsResult.rows) {
        const pathKey = normalizePathForOpenApi(ep.path_pattern);
        const method = ep.method.toLowerCase();

        if (!aggregatedSpec.paths[pathKey]) {
          aggregatedSpec.paths[pathKey] = {};
        }

        aggregatedSpec.paths[pathKey][method] = {
          operationId: `${method}_${pathKey.replace(/\//g, '_').replace(/:/g, '')}`,
          tags: [svc.name],
          summary: `${ep.method} ${ep.path_pattern}`,
          requestBody: ep.request_schema ? {
            content: {
              'application/json': {
                schema: ep.request_schema,
              },
            },
          } : undefined,
          responses: ep.response_schema ? Object.fromEntries(
            Object.entries(ep.response_schema).map(([status, schema]) => [
              status,
              {
                description: `Response ${status}`,
                content: {
                  'application/json': {
                    schema: schema,
                  },
                },
              },
            ])
          ) : {
            '200': {
              description: 'Successful response',
            },
          },
        };
      }
    }

    reply.send(aggregatedSpec);
  });

  // ── Generate AsyncAPI Spec for Event-Driven Services ──────────────────────
  fastify.get('/services/:serviceId/export/asyncapi', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    // Get service details
    const serviceResult = await pool.query(
      `SELECT s.*, o.slug as org_slug FROM services s
       JOIN organizations o ON s.org_id = o.id
       WHERE s.id = $1`,
      [serviceId]
    );

    if (serviceResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Service not found' }});
    }

    const service = serviceResult.rows[0];

    // Build AsyncAPI spec (for event-driven architectures)
    const asyncApiSpec = {
      asyncapi: '2.6.0',
      info: {
        title: `${service.name} Events`,
        version: '1.0.0',
        description: 'AsyncAPI specification for event-driven interactions',
      },
      servers: {
        production: {
          url: 'kafka://kafka.flowguard.dev:9092',
          protocol: 'kafka',
          description: 'Production Kafka cluster',
        },
      },
      channels: {},
      components: {
        schemas: {},
      },
    };

    reply.send(asyncApiSpec);
  });

  // ── Download as File ───────────────────────────────────────────────────────
  fastify.get('/services/:serviceId/export/openapi/download', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { format = 'json' } = request.query as { format?: 'json' | 'yaml' };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    // Get service for filename
    const serviceResult = await pool.query(
      `SELECT name FROM services WHERE id = $1`,
      [serviceId]
    );

    const serviceName = serviceResult.rows[0]?.name || 'service';
    const filename = `${serviceName.toLowerCase().replace(/\s+/g, '-')}-openapi.${format}`;

    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
    
    // Trigger the export logic
    (request.query as any).format = format;
    return fastify.inject({
      method: 'GET',
      url: `/v1/services/${serviceId}/export/openapi?format=${format}`,
      headers: request.headers,
    });
  });
}

/**
 * Build OpenAPI 3.0 specification from captured contracts
 */
function buildOpenApiSpec(service: any, endpoints: any[]): any {
  const spec: any = {
    openapi: '3.0.0',
    info: {
      title: `${service.name} API`,
      version: '1.0.0',
      description: `OpenAPI specification for ${service.name}, auto-generated by FlowGuard`,
      contact: {
        name: 'FlowGuard',
        url: 'https://flowguard.dev',
      },
    },
    servers: [
      {
        url: `https://api.${service.org_slug}.dev`,
        description: 'Production server',
      },
      {
        url: `https://staging-api.${service.org_slug}.dev`,
        description: 'Staging server',
      },
    ],
    paths: {},
    components: {
      schemas: {},
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [{ bearerAuth: [] }],
    tags: [
      {
        name: service.name,
        description: `${service.name} endpoints`,
      },
    ],
  };

  // Build paths from endpoints
  for (const endpoint of endpoints) {
    const path = normalizePathForOpenApi(endpoint.path_pattern);
    const method = endpoint.method.toLowerCase();

    if (!spec.paths[path]) {
      spec.paths[path] = {};
    }

    // Build operation object
    const operation: any = {
      operationId: `${method}${path.replace(/\//g, '_').replace(/:/g, '').replace(/[^a-zA-Z0-9]/g, '')}`,
      tags: [service.name],
      summary: `${endpoint.method} ${endpoint.path_pattern}`,
      description: `Auto-generated from captured traffic. Last seen: ${endpoint.last_seen_at}`,
    };

    // Add request body if present
    if (endpoint.request_schema && ['post', 'put', 'patch'].includes(method)) {
      operation.requestBody = {
        required: true,
        content: {
          'application/json': {
            schema: endpoint.request_schema,
          },
        },
      };
    }

    // Add path parameters
    const pathParams = path.match(/:\w+/g);
    if (pathParams) {
      operation.parameters = operation.parameters || [];
      for (const param of pathParams) {
        const paramName = param.slice(1);
        operation.parameters.push({
          name: paramName,
          in: 'path',
          required: true,
          schema: {
            type: 'string',
          },
          description: `${paramName} identifier`,
        });
      }
    }

    // Add responses
    if (endpoint.response_schema) {
      operation.responses = {};
      for (const [status, schema] of Object.entries(endpoint.response_schema)) {
        operation.responses[status] = {
          description: getResponseDescription(status as string),
          content: {
            'application/json': {
              schema: schema,
            },
          },
        };
      }
    } else {
      operation.responses = {
        '200': {
          description: 'Successful response',
        },
      };
    }

    spec.paths[path][method] = operation;

    // Extract schemas to components
    if (endpoint.request_schema) {
      const schemaName = `${method.toUpperCase()}${path.replace(/\//g, '_').replace(/:/g, '')}Request`;
      spec.components.schemas[schemaName] = endpoint.request_schema;
    }

    if (endpoint.response_schema) {
      for (const [status, schema] of Object.entries(endpoint.response_schema)) {
        const schemaName = `${status}${path.replace(/\//g, '_').replace(/:/g, '')}Response`;
        spec.components.schemas[schemaName] = schema;
      }
    }
  }

  return spec;
}

/**
 * Normalize path for OpenAPI (e.g., /users/:id -> /users/{id})
 */
function normalizePathForOpenApi(path: string): string {
  return path.replace(/:(\w+)/g, '{$1}');
}

/**
 * Get human-readable response description for status code
 */
function getResponseDescription(status: string): string {
  const descriptions: Record<string, string> = {
    '200': 'Successful response',
    '201': 'Resource created',
    '204': 'No content',
    '400': 'Bad request',
    '401': 'Unauthorized',
    '403': 'Forbidden',
    '404': 'Not found',
    '409': 'Conflict',
    '422': 'Validation error',
    '429': 'Too many requests',
    '500': 'Internal server error',
    '502': 'Bad gateway',
    '503': 'Service unavailable',
  };
  return descriptions[status] || `Response ${status}`;
}

/**
 * Simple JSON to YAML converter (basic implementation)
 */
function jsonToYaml(obj: any, indent = 0): string {
  const spaces = '  '.repeat(indent);
  let result = '';

  if (Array.isArray(obj)) {
    for (const item of obj) {
      if (typeof item === 'object' && item !== null) {
        result += `${spaces}- ${jsonToYaml(item, indent + 1).trimStart()}\n`;
      } else {
        result += `${spaces}- ${item}\n`;
      }
    }
  } else if (typeof obj === 'object' && obj !== null) {
    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === 'object' && value !== null) {
        result += `${spaces}${key}:\n${jsonToYaml(value, indent + 1)}`;
      } else {
        result += `${spaces}${key}: ${value}\n`;
      }
    }
  } else {
    result = `${spaces}${obj}\n`;
  }

  return result;
}
