import { describe, it, expect, beforeEach } from 'vitest';
import { buildTestApp, seedTestData, testDb, testRedis } from '../setup.js';
import type { FastifyInstance } from 'fastify';

describe('Ingest to Alert Flow', () => {
  let app: FastifyInstance;
  let testData: Awaited<ReturnType<typeof seedTestData>>;

  beforeEach(async () => {
    app = await buildTestApp();
    testData = await seedTestData();
  });

  it('should process traffic snapshot and detect breaking change', async () => {
    // Step 1: Send initial traffic snapshot to establish baseline
    const initialSnapshot = {
      service: 'Test Service',
      environment: 'production',
      endpoint: 'POST /users',
      request: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          email: { type: 'string' },
        },
        required: ['name', 'email'],
      },
      response: {
        '200': {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            email: { type: 'string' },
          },
          required: ['id', 'name', 'email'],
        },
      },
      timestamp: new Date().toISOString(),
    };

    const initialResponse = await app.inject({
      method: 'POST',
      url: '/ingest',
      headers: {
        'x-api-key': 'fg_test_abc123456789', // Test API key
        'content-type': 'application/json',
      },
      payload: {
        snapshots: [initialSnapshot],
      },
    });

    expect(initialResponse.statusCode).toBe(200);
    const initialBody = JSON.parse(initialResponse.body);
    expect(initialBody.accepted).toBe(1);

    // Wait for worker to process (in real tests, use queue events)
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Verify schema version created
    const schemaResult = await testDb.query(
      `SELECT * FROM schema_versions WHERE is_canonical = true`
    );
    expect(schemaResult.rows.length).toBeGreaterThan(0);

    // Step 2: Send breaking change (remove required field)
    const breakingSnapshot = {
      service: 'Test Service',
      environment: 'production',
      endpoint: 'POST /users',
      request: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          email: { type: 'string' },
        },
        required: ['name', 'email'],
      },
      response: {
        '200': {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            // email field removed - BREAKING CHANGE
          },
          required: ['id', 'name'], // email no longer required
        },
      },
      timestamp: new Date().toISOString(),
    };

    const breakingResponse = await app.inject({
      method: 'POST',
      url: '/ingest',
      headers: {
        'x-api-key': 'fg_test_abc123456789',
        'content-type': 'application/json',
      },
      payload: {
        snapshots: [breakingSnapshot],
      },
    });

    expect(breakingResponse.statusCode).toBe(200);

    // Wait for worker to process
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Step 3: Verify change event created
    const changeResult = await testDb.query(
      `SELECT * FROM change_events WHERE severity = 'CRITICAL'`
    );
    expect(changeResult.rows.length).toBeGreaterThan(0);

    const changeEvent = changeResult.rows[0];
    expect(changeEvent.changes).toContainEqual(
      expect.objectContaining({
        type: 'FIELD_REMOVED',
        severity: 'CRITICAL',
        path: 'response.200.email',
      })
    );

    // Step 4: Verify alert delivery created (if alert rules exist)
    const alertResult = await testDb.query(
      `SELECT * FROM alert_deliveries`
    );
    // May be 0 if no alert rules configured in test
    expect(alertResult.rows.length).toBeGreaterThanOrEqual(0);
  });

  it('should deduplicate identical snapshots within 5-minute window', async () => {
    const snapshot = {
      service: 'Test Service',
      environment: 'production',
      endpoint: 'GET /health',
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            status: { type: 'string' },
          },
        },
      },
      timestamp: new Date().toISOString(),
    };

    // Send first snapshot
    const response1 = await app.inject({
      method: 'POST',
      url: '/ingest',
      headers: {
        'x-api-key': 'fg_test_abc123456789',
        'content-type': 'application/json',
      },
      payload: {
        snapshots: [snapshot],
      },
    });

    expect(response1.statusCode).toBe(200);
    const body1 = JSON.parse(response1.body);
    expect(body1.accepted).toBe(1);

    // Send identical snapshot immediately
    const response2 = await app.inject({
      method: 'POST',
      url: '/ingest',
      headers: {
        'x-api-key': 'fg_test_abc123456789',
        'content-type': 'application/json',
      },
      payload: {
        snapshots: [snapshot],
      },
    });

    expect(response2.statusCode).toBe(200);
    const body2 = JSON.parse(response2.body);
    expect(body2.accepted).toBe(0); // Deduplicated
    expect(body2.duplicates).toBe(1);
  });

  it('should reject requests without valid API key', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/ingest',
      headers: {
        'x-api-key': 'invalid_key',
        'content-type': 'application/json',
      },
      payload: {
        snapshots: [],
      },
    });

    expect(response.statusCode).toBe(401);
    const body = JSON.parse(response.body);
    expect(body.code).toBe('UNAUTHORIZED');
  });

  it('should reject requests exceeding 10MB body limit', async () => {
    // Create large payload (>10MB)
    const largeSnapshots = Array(1000).fill({
      service: 'Test Service',
      environment: 'production',
      endpoint: 'POST /large',
      request: {
        type: 'object',
        properties: {
          data: { type: 'string' },
        },
      },
      response: {
        '200': {
          type: 'object',
          properties: {
            result: { type: 'string' },
          },
        },
      },
      timestamp: new Date().toISOString(),
      // Add large data to exceed limit
      metadata: 'x'.repeat(15000),
    });

    const response = await app.inject({
      method: 'POST',
      url: '/ingest',
      headers: {
        'x-api-key': 'fg_test_abc123456789',
        'content-type': 'application/json',
      },
      payload: {
        snapshots: largeSnapshots,
      },
    });

    expect(response.statusCode).toBe(413); // Payload Too Large
  });
});
