import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { build } from '../../src/app.js';
import type { FastifyInstance } from 'fastify';

describe('Authentication Tests', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await build({ logger: false });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('API Key Authentication', () => {
    it('should reject requests without Authorization header', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/ingest',
        payload: {
          service: 'test-service',
          env: 'test',
          snapshots: [],
        },
      });

      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({
        error: {
          code: 'UNAUTHORIZED',
          message: expect.stringContaining('API key'),
        },
      });
    });

    it('should reject requests with invalid API key format', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/ingest',
        headers: {
          authorization: 'Bearer invalid_key',
        },
        payload: {
          service: 'test-service',
          env: 'test',
          snapshots: [],
        },
      });

      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({
        error: {
          code: 'UNAUTHORIZED',
        },
      });
    });

    it('should rate limit authentication attempts', async () => {
      const requests = [];

      // Make 15 requests (limit is 10 per minute)
      for (let i = 0; i < 15; i++) {
        requests.push(
          app.inject({
            method: 'POST',
            url: '/ingest',
            headers: {
              authorization: 'Bearer fg_live_invalid_key_12345678',
              'x-forwarded-for': '192.168.1.100', // Same IP
            },
            payload: {
              service: 'test-service',
              env: 'test',
              snapshots: [],
            },
          })
        );
      }

      const responses = await Promise.all(requests);

      // At least one should be rate limited
      const rateLimited = responses.filter(r => r.statusCode === 429);
      expect(rateLimited.length).toBeGreaterThan(0);

      const rateLimitedResponse = rateLimited[0].json();
      expect(rateLimitedResponse.error.code).toBe('RATE_LIMITED');
    });

    it('should include rate limit headers', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/ingest',
        headers: {
          authorization: 'Bearer fg_live_test_key_123456789',
        },
        payload: {
          service: 'test-service',
          env: 'test',
          snapshots: [],
        },
      });

      expect(response.headers).toHaveProperty('x-ratelimit-limit');
      expect(response.headers).toHaveProperty('x-ratelimit-remaining');
      expect(response.headers).toHaveProperty('x-ratelimit-reset');
    });
  });

  describe('Clerk Authentication', () => {
    it('should reject dev tokens in non-development environment', async () => {
      // This test assumes NODE_ENV is not 'development'
      const response = await app.inject({
        method: 'GET',
        url: '/v1/api-keys',
        headers: {
          authorization: 'Bearer dev_mock_token',
        },
      });

      if (process.env.NODE_ENV !== 'development') {
        expect(response.statusCode).toBe(401);
        expect(response.json()).toMatchObject({
          error: {
            code: 'UNAUTHORIZED',
          },
        });
      }
    });

    it('should require authentication for protected routes', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/api-keys',
      });

      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({
        error: {
          code: 'UNAUTHORIZED',
        },
      });
    });
  });

  describe('Public Routes', () => {
    it('should allow access to health endpoint without auth', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/health',
      });

      expect(response.statusCode).toBe(200);
    });
  });
});
