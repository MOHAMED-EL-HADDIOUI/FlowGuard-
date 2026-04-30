import fp from 'fastify-plugin';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyPluginAsync } from 'fastify';
import { config } from '../config.js';

/**
 * Swagger/OpenAPI Documentation Plugin
 * Generates OpenAPI 3.0 spec and hosts Swagger UI at /docs
 */
const swaggerPlugin: FastifyPluginAsync = async (fastify) => {
  // Register Swagger schema generator
  await fastify.register(swagger, {
    openapi: {
      info: {
        title: 'FlowGuard API',
        description: 'Automated API contract testing and breaking change detection',
        version: '1.0.0',
        contact: {
          name: 'FlowGuard Support',
          url: 'https://flowguard.dev',
          email: 'support@flowguard.dev',
        },
        license: {
          name: 'MIT',
          url: 'https://opensource.org/licenses/MIT',
        },
      },
      servers: [
        {
          url: config.NODE_ENV === 'production'
            ? 'https://api.flowguard.dev'
            : 'http://localhost:3001',
          description: config.NODE_ENV === 'production' ? 'Production' : 'Development',
        },
      ],
      tags: [
        { name: 'ingest', description: 'Traffic ingestion endpoints' },
        { name: 'services', description: 'Service management' },
        { name: 'alerts', description: 'Alert configuration and history' },
        { name: 'api-keys', description: 'API key management' },
        { name: 'health', description: 'Health check endpoints' },
      ],
      components: {
        securitySchemes: {
          apiKey: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'API Key',
            description: 'API key authentication (format: fg_live_... or fg_test_...)',
          },
          clerkAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
            description: 'Clerk JWT token for dashboard authentication',
          },
        },
      },
    },
  });

  // Register Swagger UI
  await fastify.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
      displayRequestDuration: true,
      filter: true,
      showExtensions: true,
      showCommonExtensions: true,
      tryItOutEnabled: true,
    },
    staticCSP: true,
    transformStaticCSP: (header) => header,
  });

  fastify.log.info('Swagger documentation available at /docs');
};

export default fp(swaggerPlugin);
