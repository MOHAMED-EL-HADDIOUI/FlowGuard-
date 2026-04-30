import type { FastifyError, FastifyRequest, FastifyReply } from 'fastify';
import { captureError } from '../lib/sentry.js';

/**
 * Enhanced error handler with Sentry integration and user-friendly messages
 */
export async function errorHandlerPlugin(app: any) {
  app.setErrorHandler(async (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    // Extract context for error tracking
    const context = {
      requestId: request.id,
      userId: (request as any).user?.id,
      orgId: (request as any).org?.id,
      method: request.method,
      url: request.url,
      statusCode: error.statusCode || 500,
    };

    // Log error with full context
    request.log.error({
      err: error,
      ...context,
    }, 'Request error');

    // Capture in Sentry for non-4xx errors
    if (!error.statusCode || error.statusCode >= 500) {
      captureError(error, context);
    }

    // Map errors to user-friendly messages
    const errorResponse = mapErrorToResponse(error, request.id);

    reply.status(error.statusCode || 500).send(errorResponse);
  });
}

/**
 * Map internal errors to user-friendly API responses
 */
function mapErrorToResponse(error: FastifyError, requestId: string) {
  const baseResponse = {
    code: error.code || 'INTERNAL_ERROR',
    message: error.message,
    requestId,
    docs: 'https://docs.flowguard.dev/errors',
  };

  // Map common errors to user-friendly messages
  const errorMappings: Record<string, { code: string; message: string }> = {
    'FST_ERR_VALIDATION': {
      code: 'VALIDATION_ERROR',
      message: 'Invalid request data. Please check your input and try again.',
    },
    'FST_JWT_AUTHORIZATION_TOKEN_INVALID': {
      code: 'UNAUTHORIZED',
      message: 'Invalid authentication token. Please sign in again.',
    },
    'FST_JWT_AUTHORIZATION_TOKEN_EXPIRED': {
      code: 'UNAUTHORIZED',
      message: 'Your session has expired. Please sign in again.',
    },
    'ECONNREFUSED': {
      code: 'SERVICE_UNAVAILABLE',
      message: 'Unable to connect to database. Please try again in a moment.',
    },
    'ETIMEDOUT': {
      code: 'TIMEOUT',
      message: 'Request timed out. Please try again.',
    },
    'RATE_LIMIT_EXCEEDED': {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests. Please try again in a few minutes.',
    },
    'INVALID_API_KEY': {
      code: 'UNAUTHORIZED',
      message: 'Invalid API key. Please check your credentials.',
    },
    'INSUFFICIENT_PERMISSIONS': {
      code: 'FORBIDDEN',
      message: 'You do not have permission to perform this action.',
    },
    'SERVICE_NOT_FOUND': {
      code: 'NOT_FOUND',
      message: 'Service not found. It may have been deleted.',
    },
    'ORGANIZATION_NOT_FOUND': {
      code: 'NOT_FOUND',
      message: 'Organization not found.',
    },
  };

  const mapping = errorMappings[error.code || ''];
  if (mapping) {
    return {
      ...baseResponse,
      code: mapping.code,
      message: mapping.message,
    };
  }

  // For 500 errors, don't expose internal details
  if (!error.statusCode || error.statusCode >= 500) {
    return {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred. Our team has been notified.',
      requestId,
      docs: 'https://docs.flowguard.dev/errors',
    };
  }

  return baseResponse;
}

/**
 * Not found handler for unknown routes
 */
export async function notFoundHandlerPlugin(app: any) {
  app.setNotFoundHandler(async (request: FastifyRequest, reply: FastifyReply) => {
    request.log.warn({
      method: request.method,
      url: request.url,
      requestId: request.id,
    }, 'Route not found');

    reply.status(404).send({
      code: 'NOT_FOUND',
      message: `Route ${request.method} ${request.url} not found`,
      requestId: request.id,
      docs: 'https://docs.flowguard.dev/api',
    });
  });
}
