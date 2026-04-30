import { describe, it, expect, beforeEach } from 'vitest';
import { buildTestApp, seedTestData, testDb } from '../setup.js';
import type { FastifyInstance } from 'fastify';

describe('API Routes - Authentication', () => {
  let app: FastifyInstance;
  let testData: Awaited<ReturnType<typeof seedTestData>>;

  beforeEach(async () => {
    app = await buildTestApp();
    testData = await seedTestData();
  });

  describe('GET /health', () => {
    it('should return 200 without authentication', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/health',
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.status).toBe('ok');
    });
  });

  describe('API Key Authentication', () => {
    it('should accept valid API key with correct prefix', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/dashboard/services',
        headers: {
          'x-api-key': 'fg_test_abc123456789',
        },
      });

      expect(response.statusCode).not.toBe(401);
    });

    it('should reject invalid API key', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/dashboard/services',
        headers: {
          'x-api-key': 'invalid_key',
        },
      });

      expect(response.statusCode).toBe(401);
      const body = JSON.parse(response.body);
      expect(body.code).toBe('UNAUTHORIZED');
    });

    it('should reject request without API key', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/dashboard/services',
      });

      expect(response.statusCode).toBe(401);
    });

    it('should reject API key without required scope', async () => {
      // Create API key with only 'read' scope
      await testDb.query(
        `INSERT INTO api_keys (id, organization_id, name, key_prefix, key_hash, scopes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        ['key_readonly', testData.orgId, 'Read Only Key', 'fg_test_xyz', '$2b$10$abcdefghijklmnopqrstuv', ['read']]
      );

      const response = await app.inject({
        method: 'POST',
        url: '/ingest',
        headers: {
          'x-api-key': 'fg_test_xyz123456789',
        },
        payload: {
          snapshots: [],
        },
      });

      expect(response.statusCode).toBe(403);
      const body = JSON.parse(response.body);
      expect(body.code).toBe('FORBIDDEN');
    });
  });

  describe('Clerk Authentication', () => {
    it('should accept valid Clerk JWT', async () => {
      // Note: In real tests, use a test JWT or mock Clerk verification
      const response = await app.inject({
        method: 'GET',
        url: '/v1/dashboard/services',
        headers: {
          'authorization': 'Bearer dev_test_token', // Dev mode bypass
        },
      });

      // Should not return 401 (may return 200 or other status)
      expect(response.statusCode).not.toBe(401);
    });

    it('should reject invalid JWT', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/dashboard/services',
        headers: {
          'authorization': 'Bearer invalid_token',
        },
      });

      expect(response.statusCode).toBe(401);
    });
  });
});

describe('API Routes - Dashboard', () => {
  let app: FastifyInstance;
  let testData: Awaited<ReturnType<typeof seedTestData>>;

  beforeEach(async () => {
    app = await buildTestApp();
    testData = await seedTestData();
  });

  describe('GET /v1/dashboard/services', () => {
    it('should return list of services for organization', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/dashboard/services',
        headers: {
          'x-api-key': 'fg_test_abc123456789',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.services).toBeInstanceOf(Array);
      expect(body.services.length).toBeGreaterThan(0);
      expect(body.services[0]).toHaveProperty('id');
      expect(body.services[0]).toHaveProperty('name');
    });

    it('should support pagination', async () => {
      // Create multiple services
      for (let i = 0; i < 5; i++) {
        await testDb.query(
          `INSERT INTO services (id, organization_id, name, created_at)
           VALUES ($1, $2, $3, NOW())`,
          [`svc_test_${i}`, testData.orgId, `Service ${i}`]
        );
      }

      const response = await app.inject({
        method: 'GET',
        url: '/v1/dashboard/services?limit=2&cursor=svc_test_001',
        headers: {
          'x-api-key': 'fg_test_abc123456789',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.services.length).toBeLessThanOrEqual(2);
      expect(body).toHaveProperty('nextCursor');
    });
  });

  describe('POST /v1/dashboard/services', () => {
    it('should create new service', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/dashboard/services',
        headers: {
          'x-api-key': 'fg_test_abc123456789',
          'content-type': 'application/json',
        },
        payload: {
          name: 'New Service',
          description: 'Test service',
        },
      });

      expect(response.statusCode).toBe(201);
      const body = JSON.parse(response.body);
      expect(body.service).toHaveProperty('id');
      expect(body.service.name).toBe('New Service');

      // Verify in database
      const result = await testDb.query(
        `SELECT * FROM services WHERE id = $1`,
        [body.service.id]
      );
      expect(result.rows.length).toBe(1);
    });

    it('should reject invalid service name', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/v1/dashboard/services',
        headers: {
          'x-api-key': 'fg_test_abc123456789',
          'content-type': 'application/json',
        },
        payload: {
          name: '', // Empty name
        },
      });

      expect(response.statusCode).toBe(400);
      const body = JSON.parse(response.body);
      expect(body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /v1/dashboard/changes', () => {
    it('should return recent changes', async () => {
      // Create test change event
      await testDb.query(
        `INSERT INTO change_events (id, endpoint_id, schema_version_id, severity, changes, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())`,
        [
          'chg_test_001',
          'ep_test_001',
          'sv_test_001',
          'CRITICAL',
          JSON.stringify([
            {
              type: 'FIELD_REMOVED',
              severity: 'CRITICAL',
              path: 'response.200.email',
              message: 'Required field removed',
            },
          ]),
        ]
      );

      const response = await app.inject({
        method: 'GET',
        url: '/v1/dashboard/changes',
        headers: {
          'x-api-key': 'fg_test_abc123456789',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.changes).toBeInstanceOf(Array);
    });

    it('should filter by severity', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/dashboard/changes?severity=CRITICAL',
        headers: {
          'x-api-key': 'fg_test_abc123456789',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      body.changes.forEach((change: any) => {
        expect(change.severity).toBe('CRITICAL');
      });
    });
  });
});

describe('API Routes - Error Handling', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = await buildTestApp();
  });

  it('should return 404 for unknown routes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/unknown/route',
    });

    expect(response.statusCode).toBe(404);
    const body = JSON.parse(response.body);
    expect(body.code).toBe('NOT_FOUND');
  });

  it('should return 405 for unsupported methods', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: '/health',
    });

    expect(response.statusCode).toBe(405);
  });

  it('should return 400 for malformed JSON', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/ingest',
      headers: {
        'x-api-key': 'fg_test_abc123456789',
        'content-type': 'application/json',
      },
      payload: 'invalid json{',
    });

    expect(response.statusCode).toBe(400);
  });
});
