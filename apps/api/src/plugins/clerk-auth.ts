import type { FastifyRequest, FastifyReply } from 'fastify';
import type { UserContext } from './clerk.js';

/**
 * Helper function to authenticate Clerk users and return user context.
 * Throws appropriate errors if authentication fails.
 */
export async function authenticateClerk(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<UserContext | null> {
  if (!request.user) {
    reply.status(401).send({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required',
        docs: 'https://docs.flowguard.dev/errors/UNAUTHORIZED',
      },
    });
    return null;
  }

  return request.user;
}
