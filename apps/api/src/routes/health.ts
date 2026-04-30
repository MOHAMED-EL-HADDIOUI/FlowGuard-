import type { FastifyInstance } from 'fastify';
import { pool } from '../db.js';
import { redis } from '../redis.js';

export async function healthRoutes(fastify: FastifyInstance) {
  // Basic health check (legacy endpoint)
  fastify.get('/health', async (_request, reply) => {
    const checks: Record<string, 'ok' | 'unhealthy'> = {};

    // Check PostgreSQL
    try {
      await pool.query('SELECT 1');
      checks.database = 'ok';
    } catch {
      checks.database = 'unhealthy';
    }

    // Check Redis
    try {
      await redis.ping();
      checks.redis = 'ok';
    } catch {
      checks.redis = 'unhealthy';
    }

    const allHealthy = Object.values(checks).every(s => s === 'ok');

    return reply.status(allHealthy ? 200 : 503).send({
      status: allHealthy ? 'ok' : 'degraded',
      checks,
      timestamp: new Date().toISOString(),
    });
  });

  // Kubernetes liveness probe - is the app running?
  fastify.get('/health/live', async (_request, reply) => {
    return reply.status(200).send({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
  });

  // Kubernetes readiness probe - can the app serve traffic?
  fastify.get('/health/ready', async (_request, reply) => {
    const checks: Record<string, { status: 'pass' | 'fail'; responseTime?: number; message?: string; details?: any }> = {};

    // Check database
    try {
      const dbStart = Date.now();
      await pool.query('SELECT 1');
      checks.database = {
        status: 'pass',
        responseTime: Date.now() - dbStart,
      };
    } catch (error) {
      checks.database = {
        status: 'fail',
        message: error instanceof Error ? error.message : 'Database connection failed',
      };
    }

    // Check Redis
    try {
      const redisStart = Date.now();
      await redis.ping();
      checks.redis = {
        status: 'pass',
        responseTime: Date.now() - redisStart,
      };
    } catch (error) {
      checks.redis = {
        status: 'fail',
        message: error instanceof Error ? error.message : 'Redis connection failed',
      };
    }

    // Check database pool health
    try {
      checks.database_pool = {
        status: 'pass',
        details: {
          total: pool.totalCount,
          idle: pool.idleCount,
          waiting: pool.waitingCount,
        },
      };

      // Warn if pool is exhausted
      if (pool.waitingCount > 5) {
        checks.database_pool.status = 'fail';
        checks.database_pool.message = 'Database pool exhausted - too many waiting connections';
      }
    } catch (error) {
      checks.database_pool = {
        status: 'fail',
        message: 'Unable to check pool status',
      };
    }

    // Determine overall status
    const failedChecks = Object.values(checks).filter(c => c.status === 'fail');
    const status = failedChecks.length === 0 ? 'healthy' : failedChecks.length < Object.keys(checks).length ? 'degraded' : 'unhealthy';
    const statusCode = status === 'healthy' ? 200 : 503;

    return reply.status(statusCode).send({
      status,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      checks,
    });
  });
}