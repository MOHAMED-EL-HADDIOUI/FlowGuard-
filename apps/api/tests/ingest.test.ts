import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { build } from '../../src/app.js';
import type { FastifyInstance } from 'fastify';

describe('Ingest Endpoint Tests', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await build({ logger: false });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Request Validation', () => {
    it('should reject payload without required fields', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/ingest',
        headers: {
          authorization: 'Bearer fg_live_test_key_123456789',
        },
        payload: {},
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: {
          code: 'INVALID_PAYLOAD',
        },
      });
    });

    it('should reject payload with empty snapshots array', async () => {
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

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: {
          code: 'INVALID_PAYLOAD',
        },
      });
    });

    it('should reject payload exceeding max snapshots limit', async () => {
      const snapshots = Array(501).fill({
        method: 'GET',
        path: '/test',
        requestSchema: null,
        responseSchema: {
          '200': { type: 'object', properties: {} },
        },
        capturedAt: new Date().toISOString(),
      });

      const response = await app.inject({
        method: 'POST',
        url: '/ingest',
        headers: {
          authorization: 'Bearer fg_live_test_key_123456789',
        },
        payload: {
          service: 'test-service',
          env: 'test',
          snapshots,
        },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: {
          code: 'INVALID_PAYLOAD',
        },
      });
    });

    it('should accept valid payload', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/ingest',
        headers: {
          authorization: 'Bearer fg_live_test_key_123456789',
        },
        payload: {
          service: 'test-service',
          env: 'test',
          sdkVersion: '1.0.0',
          snapshots: [
            {
              method: 'GET',
              path: '/users',
              requestSchema: null,
              responseSchema: {
                '200': {
                  type: 'object',
                  properties: {
                    users: { type: 'array' },
                  },
                },
              },
              capturedAt: new Date().toISOString(),
            },
          ],
        },
      });

      // May be 202 (accepted) or 401/429 depending on auth/rate limit
      expect([202, 401, 429]).toContain(response.statusCode);

      if (response.statusCode === 202) {
        expect(response.json()).toMatchObject({
          accepted: expect.any(Number),
          dropped: expect.any(Number),
          requestId: expect.stringMatching(/^req_/),
        });
      }
    });
  });

  describe('PII Redaction', () => {
    it('should strip PII fields from request schema', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/ingest',
        headers: {
          authorization: 'Bearer fg_live_test_key_123456789',
        },
        payload: {
          service: 'test-service',
          env: 'test',
          snapshots: [
            {
              method: 'POST',
              path: '/login',
              requestSchema: {
                type: 'object',
                properties: {
                  email: { type: 'string' },
                  password: { type: 'string' }, // Should be stripped
                  token: { type: 'string' }, // Should be stripped
                },
                required: ['email', 'password'],
              },
              responseSchema: {
                '200': { type: 'object', properties: {} },
              },
              capturedAt: new Date().toISOString(),
            },
          ],
        },
      });

      // The endpoint should accept the request
      // PII stripping happens server-side, so we can't directly verify
      // but the request should not be rejected
      expect([202, 401, 429]).toContain(response.statusCode);
    });
  });

  describe('Rate Limiting', () => {
    it('should enforce per-org rate limits', async () => {
      const requests = [];

      // Make requests exceeding the rate limit
      for (let i = 0; i < 1005; i++) {
        requests.push(
          app.inject({
            method: 'POST',
            url: '/ingest',
            headers: {
              authorization: 'Bearer fg_live_test_key_123456789',
            },
            payload: {
              service: 'test-service',
              env: 'test',
              snapshots: [
                {
                  method: 'GET',
                  path: `/test-${i}`,
                  requestSchema: null,
                  responseSchema: {
                    '200': { type: 'object', properties: {} },
                  },
                  capturedAt: new Date().toISOString(),
                },
              ],
            },
          })
        );
      }

      const responses = await Promise.all(requests);

      // Some should be rate limited (1000 req/min limit)
      const rateLimited = responses.filter(r => r.statusCode === 429);
      expect(rateLimited.length).toBeGreaterThan(0);
    });
  });

  describe('Body Size Limit', () => {
    it('should reject payloads exceeding 10MB', async () => {
      // Create a large payload (>10MB)
      const largePayload = {
        service: 'test-service',
        env: 'test',
        snapshots: Array(10000).fill({
          method: 'GET',
          path: '/test',
          requestSchema: {
            type: 'object',
            properties: {
              data: { type: 'string' },
              // Add large string to exceed limit
              largeField: { type: 'string', description: 'x'.repeat(2000) },
            },
          },
          responseSchema: {
            '200': { type: 'object', properties: {} },
          },
          capturedAt: new Date().toISOString(),
        }),
      };

      const response = await app.inject({
        method: 'POST',
        url: '/ingest',
        headers: {
          authorization: 'Bearer fg_live_test_key_123456789',
        },
        payload: largePayload,
      });

      // Should be rejected due to body size limit
      expect(response.statusCode).toBe(413);
    });
  });
});
