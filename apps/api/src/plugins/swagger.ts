import type { FastifyInstance } from 'fastify';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUI from '@fastify/swagger-ui';

/**
 * OpenAPI documentation configuration
 */
export async function setupSwagger(app: FastifyInstance) {
  // Register Swagger plugin
  await app.register(fastifySwagger, {
    openapi: {
      info: {
        title: 'FlowGuard API',
        description: 'Automated API contract testing service - detect breaking changes before they break consumers',
        version: '1.0.0',
        contact: {
          name: 'FlowGuard Support',
          url: 'https://flowguard.dev/support',
          email: 'support@flowguard.dev',
        },
        license: {
          name: 'MIT',
          url: 'https://opensource.org/licenses/MIT',
        },
      },
      servers: [
        {
          url: 'http://localhost:3001',
          description: 'Development server',
        },
        {
          url: 'https://api.flowguard.dev',
          description: 'Production server',
        },
      ],
      tags: [
        { name: 'Health', description: 'Health check endpoints' },
        { name: 'Ingest', description: 'Traffic ingestion endpoints' },
        { name: 'Dashboard', description: 'Dashboard API endpoints' },
        { name: 'Alerts', description: 'Alert management endpoints' },
        { name: 'Services', description: 'Service management endpoints' },
        { name: 'Changes', description: 'Schema change endpoints' },
      ],
      components: {
        securitySchemes: {
          apiKey: {
            type: 'apiKey',
            name: 'x-api-key',
            in: 'header',
            description: 'API key for authentication (format: fg_live_... or fg_test_...)',
          },
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
            description: 'Clerk JWT token for dashboard authentication',
          },
        },
        schemas: {
          Error: {
            type: 'object',
            properties: {
              code: {
                type: 'string',
                description: 'Error code',
                example: 'VALIDATION_ERROR',
              },
              message: {
                type: 'string',
                description: 'Human-readable error message',
                example: 'Invalid request data',
              },
              requestId: {
                type: 'string',
                description: 'Request ID for debugging',
                example: '550e8400-e29b-41d4-a716-446655440000',
              },
              docs: {
                type: 'string',
                description: 'Link to error documentation',
                example: 'https://docs.flowguard.dev/errors',
              },
            },
          },
          TrafficSnapshot: {
            type: 'object',
            required: ['service', 'environment', 'endpoint', 'request', 'response', 'timestamp'],
            properties: {
              service: {
                type: 'string',
                description: 'Service name',
                example: 'user-service',
              },
              environment: {
                type: 'string',
                description: 'Environment name',
                example: 'production',
              },
              endpoint: {
                type: 'string',
                description: 'API endpoint',
                example: 'POST /users',
              },
              request: {
                type: 'object',
                description: 'JSON Schema for request body',
              },
              response: {
                type: 'object',
                description: 'JSON Schema for response by status code',
                additionalProperties: {
                  type: 'object',
                },
              },
              timestamp: {
                type: 'string',
                format: 'date-time',
                description: 'Timestamp of the request',
              },
            },
          },
          Change: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: [
                  'FIELD_ADDED',
                  'FIELD_REMOVED',
                  'FIELD_RENAMED',
                  'TYPE_CHANGED',
                  'REQUIRED_ADDED',
                  'REQUIRED_REMOVED',
                  'ENUM_VALUES_CHANGED',
                  'RESPONSE_STATUS_ADDED',
                  'RESPONSE_STATUS_REMOVED',
                  'ARRAY_ITEMS_CHANGED',
                  'OBJECT_PROPERTIES_CHANGED',
                ],
                description: 'Type of change detected',
              },
              severity: {
                type: 'string',
                enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'],
                description: 'Severity level of the change',
              },
              path: {
                type: 'string',
                description: 'JSON path to the changed field',
                example: 'response.200.email',
              },
              message: {
                type: 'string',
                description: 'Human-readable description of the change',
              },
              oldValue: {
                description: 'Previous value (if applicable)',
              },
              newValue: {
                description: 'New value (if applicable)',
              },
            },
          },
          Service: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                description: 'Service ID',
                example: 'svc_abc123',
              },
              name: {
                type: 'string',
                description: 'Service name',
                example: 'User Service',
              },
              description: {
                type: 'string',
                description: 'Service description',
              },
              createdAt: {
                type: 'string',
                format: 'date-time',
              },
              updatedAt: {
                type: 'string',
                format: 'date-time',
              },
            },
          },
          Pagination: {
            type: 'object',
            properties: {
              cursor: {
                type: 'string',
                description: 'Cursor for pagination',
              },
              limit: {
                type: 'integer',
                description: 'Number of items per page',
                default: 20,
                minimum: 1,
                maximum: 100,
              },
            },
          },
        },
      },
    },
  });

  // Register Swagger UI
  await app.register(fastifySwaggerUI, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
      displayRequestDuration: true,
    },
    staticCSP: true,
    transformStaticCSP: (header) => header,
  });

  console.log('📚 API documentation available at /docs');
}
