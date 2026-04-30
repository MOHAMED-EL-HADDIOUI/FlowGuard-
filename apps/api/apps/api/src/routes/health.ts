import type { FastifyInstance } from 'fastify';
import { pool } from '../db.js';
import { authenticateClerk } from '../plugins/clerk-auth.js';

/**
 * Health check routes
 */
export async function healthRoutes(fastify: FastifyInstance) {
  // Basic health check
  fastify.get('/health', {
    schema: {
      description: 'Health check endpoint',
      tags: ['health'],
      response: {
        200: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['healthy', 'degraded', 'unhealthy'] },
            timestamp: { type: 'string', format: 'date-time' },
            version: { type: 'string' },
            uptime: { type: 'number', description: 'Uptime in seconds' },
          },
        },
      },
    },
  }, async (request, reply) => {
    return {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      uptime: process.uptime(),
    };
  });

  // Detailed health check with dependencies
  fastify.get('/health/detailed', {
    schema: {
      description: 'Detailed health check including database and Redis',
      tags: ['health'],
      response: {
        200: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            timestamp: { type: 'string' },
            checks: {
              type: 'object',
              properties: {
                database: {
                  type: 'object',
                  properties: {
                    status: { type: 'string' },
                    latency: { type: 'number' },
                  },
                },
                redis: {
                  type: 'object',
                  properties: {
                    status: { type: 'string' },
                    latency: { type: 'number' },
                  },
                },
              },
            },
          },
        },
      },
    },
  }, async (request, reply) => {
    const checks: any = {};

    // Check database
    try {
      const start = Date.now();
      await pool.query('SELECT 1');
      checks.database = {
        status: 'healthy',
        latency: Date.now() - start,
      };
    } catch (error) {
      checks.database = {
        status: 'unhealthy',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }

    // Check Redis
    try {
      const { redis } = await import('../redis.js');
      const start = Date.now();
      await redis.ping();
      checks.redis = {
        status: 'healthy',
        latency: Date.now() - start,
      };
    } catch (error) {
      checks.redis = {
        status: 'unhealthy',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }

    const allHealthy = Object.values(checks).every((check: any) => check.status === 'healthy');
    const status = allHealthy ? 'healthy' : 'degraded';

    if (!allHealthy) {
      reply.status(503);
    }

    return {
      status,
      timestamp: new Date().toISOString(),
      checks,
    };
  });

  // Readiness probe (for Kubernetes)
  fastify.get('/health/ready', {
    schema: {
      description: 'Readiness probe - checks if service can accept traffic',
      tags: ['health'],
    },
  }, async (request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { ready: true };
    } catch {
      reply.status(503);
      return { ready: false };
    }
  });

  // Liveness probe (for Kubernetes)
  fastify.get('/health/live', {
    schema: {
      description: 'Liveness probe - checks if service is running',
      tags: ['health'],
    },
  }, async (request, reply) => {
    return { alive: true };
  });
}
