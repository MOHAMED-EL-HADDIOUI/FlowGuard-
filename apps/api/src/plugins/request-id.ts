import type { FastifyRequest, FastifyReply } from 'fastify';
import { randomUUID } from 'crypto';

declare module 'fastify' {
  interface FastifyRequest {
    id: string;
  }
}

/**
 * Request ID middleware for distributed tracing
 * Adds X-Request-ID header to all requests and responses
 */
export async function requestIdPlugin(app: any) {
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    // Use existing request ID or generate new one
    const requestId =
      request.headers['x-request-id'] as string ||
      request.headers['x-correlation-id'] as string ||
      randomUUID();

    // Store on request object
    request.id = requestId;

    // Add to response headers
    reply.header('x-request-id', requestId);

    // Add to logger context
    request.log = request.log.child({ requestId });
  });

  app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
    // Log request completion with timing
    const responseTime = reply.elapsedTime || 0;
    request.log.info({
      method: request.method,
      url: request.url,
      statusCode: reply.statusCode,
      responseTime,
    }, 'Request completed');
  });
}
