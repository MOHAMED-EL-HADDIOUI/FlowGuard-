import Fastify, { FastifyInstance, FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import sensible from '@fastify/sensible';
import { config } from './config.js';
import { ingestRoutes } from './routes/ingest.js';
import { healthRoutes } from './routes/health.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { stripeRoutes } from './routes/billing.js';
import { alertRoutes } from './routes/alerts.js';
import { impactRoutes } from './routes/impact.js';
import { openapiRoutes } from './routes/openapi.js';
import { sseRoutes } from './routes/sse.js';
import { mockRoutes } from './routes/mock.js';
import { webhookRoutes } from './routes/webhooks.js';
import { aiRoutes } from './routes/ai.js';
import { graphqlRoutes } from './routes/graphql.js';
import { grpcRoutes } from './routes/grpc.js';
import { versioningRoutes } from './routes/versioning.js';
import { slaRoutes } from './routes/sla.js';
import { collaborationRoutes } from './routes/collaboration.js';
import { securityRoutes } from './routes/security.js';
import { apiKeyRoutes } from './routes/api-keys.js';
import { setupSwagger } from './plugins/swagger.js';
import auditLogPlugin from './plugins/audit-log.js';
import clerkAuth from './plugins/clerk.js';
import { REQUEST_BODY_LIMIT_BYTES } from './constants.js';

export interface BuildOptions {
  logger?: boolean | FastifyServerOptions['logger'];
}

/**
 * Build and configure the Fastify application
 * Separated from server startup for testing purposes
 */
export async function build(opts: BuildOptions = {}): Promise<FastifyInstance> {
  const fastify = Fastify({
    logger: opts.logger !== undefined ? opts.logger : {
      level: config.NODE_ENV === 'development' ? 'debug' : 'info',
      transport:
        config.NODE_ENV === 'development'
          ? { target: 'pino-pretty', options: { colorize: true } }
          : undefined,
    },
    bodyLimit: REQUEST_BODY_LIMIT_BYTES,
  });

  // Plugins
  await fastify.register(cors, {
    origin: (origin, cb) => {
      // Allow requests with no origin (like mobile apps or curl)
      if (!origin) {
        cb(null, true);
        return;
      }
      if (config.ALLOWED_ORIGINS.includes(origin) || config.NODE_ENV === 'development') {
        cb(null, true);
        return;
      }
      cb(new Error('Not allowed by CORS'), false);
    },
    credentials: true,
  });

  await fastify.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'", 'https://clerk.flowguard.dev'],
      },
    },
    referrerPolicy: { policy: 'same-origin' },
  });

  await fastify.register(sensible);
  await fastify.register(clerkAuth);
  await fastify.register(auditLogPlugin);

  // Register Swagger documentation (must be before routes)
  await setupSwagger(fastify);

  // Routes
  await fastify.register(healthRoutes);
  await fastify.register(ingestRoutes);
  await fastify.register(dashboardRoutes, { prefix: '/v1' });
  await fastify.register(alertRoutes, { prefix: '/v1' });
  await fastify.register(impactRoutes, { prefix: '/v1' });
  await fastify.register(openapiRoutes, { prefix: '/v1' });
  await fastify.register(sseRoutes, { prefix: '/v1' });
  await fastify.register(mockRoutes, { prefix: '/v1' });
  await fastify.register(webhookRoutes, { prefix: '/v1' });
  await fastify.register(aiRoutes, { prefix: '/v1' });
  await fastify.register(graphqlRoutes, { prefix: '/v1' });
  await fastify.register(grpcRoutes, { prefix: '/v1' });
  await fastify.register(versioningRoutes, { prefix: '/v1' });
  await fastify.register(slaRoutes, { prefix: '/v1' });
  await fastify.register(collaborationRoutes, { prefix: '/v1' });
  await fastify.register(securityRoutes, { prefix: '/v1' });
  await fastify.register(apiKeyRoutes, { prefix: '/v1' });
  await fastify.register(stripeRoutes);

  // Return 405 when a path exists but the requested HTTP method is not registered.
  // Keep genuinely unknown paths as stable 404 responses for clients.
  const supportedMethods = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
  fastify.setNotFoundHandler((request, reply) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const allowedMethods = supportedMethods.filter((method) =>
      fastify.hasRoute({ method, url: pathname }),
    );

    if (allowedMethods.length > 0) {
      return reply
        .header('Allow', allowedMethods.join(', '))
        .status(405)
        .send({
          code: 'METHOD_NOT_ALLOWED',
          message: `Method ${request.method} is not allowed for this route`,
        });
    }

    return reply.status(404).send({
      code: 'NOT_FOUND',
      message: 'Route not found',
    });
  });

  return fastify;
}
