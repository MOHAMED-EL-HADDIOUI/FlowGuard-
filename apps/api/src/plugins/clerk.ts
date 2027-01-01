import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import fp from 'fastify-plugin';
import { config } from '../config.js';

export interface UserContext {
  userId: string;
  clerkId: string;
  orgs: { id: string; role: string }[];
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: UserContext;
  }
}

/**
 * Clerk Authentication Plugin
 * Verifies Clerk JWT tokens using the CLERK_SECRET_KEY.
 * Skips auth for public routes (/ingest, /health, /billing/webhooks).
 */
const authPlugin: FastifyPluginAsync = async (fastify) => {
  fastify.decorateRequest('user', undefined as any);

  fastify.addHook('preHandler', async (request: FastifyRequest, reply: FastifyReply) => {
    // Skip auth for public routes
    if (
      request.url.startsWith('/ingest') ||
      request.url.startsWith('/health') ||
      request.url.startsWith('/billing/webhooks') ||
      request.url.startsWith('/v1/internal/broadcast')
    ) {
      return;
    }

    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({ error: { code: 'UNAUTHORIZED', message: 'Missing token' } });
    }

    const token = authHeader.slice(7);

    // SECURITY: Development bypass - only allow in development mode with explicit check
    // This prevents accidental bypass in production if NODE_ENV is misconfigured
    if (token.startsWith('dev_')) {
      if (config.NODE_ENV !== 'development' && config.NODE_ENV !== 'test') {
        fastify.log.error('Attempted to use dev_ token in non-development environment');
        return reply.status(401).send({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Invalid authentication token',
          },
        });
      }

      // Only allow dev tokens in development
      request.user = {
        userId: 'usr_mock_001',
        clerkId: 'dev_user_001',
        orgs: [{ id: 'org_mock_acme', role: 'owner' }],
      };
      fastify.log.debug('Using development mock user');
      return;
    }

    try {
      // Verify the Clerk session token using the Clerk Backend SDK
      const { verifyToken } = await import('@clerk/backend');
      const claims = await verifyToken(token, {
        secretKey: config.CLERK_SECRET_KEY,
      });

      // Extract user info from verified claims
      const userId = claims.sub;
      const orgId = claims.org_id as string | undefined;
      const orgRole = claims.org_role as string | undefined;

      request.user = {
        userId,
        clerkId: claims.sid as string || userId,
        orgs: orgId
          ? [{ id: orgId, role: orgRole || 'member' }]
          : [],
      };
    } catch (err: any) {
      fastify.log.warn({ err: err.message }, 'Clerk JWT verification failed');
      return reply.status(401).send({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Invalid or expired authentication token',
        },
      });
    }
  });
};

export default fp(authPlugin);