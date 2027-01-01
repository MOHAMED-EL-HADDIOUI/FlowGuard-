import { beforeAll, afterAll, afterEach } from 'vitest';
import { build } from '../src/app.js';
import { Pool } from 'pg';
import Redis from 'ioredis';
import bcrypt from 'bcrypt';
import { API_KEY_PREFIX_LENGTH, BCRYPT_ROUNDS } from '../src/constants.js';

export const TEST_API_KEY = 'fg_test_abc12345678901234567';
export const TEST_READONLY_API_KEY = 'fg_test_xyz12345678901234567';

const TEST_IDS = {
  organization: '00000000-0000-4000-8000-000000000001',
  user: '00000000-0000-4000-8000-000000000002',
  apiKey: '00000000-0000-4000-8000-000000000003',
  readonlyApiKey: '00000000-0000-4000-8000-000000000004',
  service: '00000000-0000-4000-8000-000000000005',
  environment: '00000000-0000-4000-8000-000000000006',
  endpoint: '00000000-0000-4000-8000-000000000007',
  schemaVersion: '00000000-0000-4000-8000-000000000008',
  changeEvent: '00000000-0000-4000-8000-000000000009',
};

// Test database connection
const testDb = new Pool({
  connectionString:
    process.env.TEST_DATABASE_URL ||
    'postgresql://flowguard:flowguard@localhost:5432/flowguard_test',
  max: 5,
});

// Test Redis connection
const testRedis = new Redis(process.env.TEST_REDIS_URL || 'redis://localhost:6379/1');

// Build Fastify app for testing
export async function buildTestApp() {
  return build({ logger: false });
}

// Clean database before each test
export async function cleanDatabase() {
  await testDb.query(
    'TRUNCATE TABLE organizations, users, members, api_keys, services, environments, endpoints, schema_versions, change_events, alert_rules, alert_deliveries, usage_records, audit_logs, health_scores CASCADE',
  );
}

// Seed test data using the current UUID schema and API-key contract.
export async function seedTestData() {
  await testDb.query(
    `INSERT INTO organizations (id, name, slug, plan, created_at)
     VALUES ($1, $2, $3, $4, NOW())`,
    [TEST_IDS.organization, 'Test Organization', 'test-organization', 'pro'],
  );

  await testDb.query(
    `INSERT INTO users (id, clerk_id, email, name, created_at)
     VALUES ($1, $2, $3, $4, NOW())`,
    [TEST_IDS.user, 'clerk_test_001', 'test@example.com', 'Test User'],
  );

  await testDb.query(
    `INSERT INTO members (org_id, user_id, role, joined_at)
     VALUES ($1, $2, $3, NOW())`,
    [TEST_IDS.organization, TEST_IDS.user, 'owner'],
  );

  const validKeyHash = await bcrypt.hash(TEST_API_KEY, BCRYPT_ROUNDS);
  await testDb.query(
    `INSERT INTO api_keys (id, org_id, name, key_hash, prefix, scope, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
    [
      TEST_IDS.apiKey,
      TEST_IDS.organization,
      'Test Key',
      validKeyHash,
      TEST_API_KEY.slice(0, API_KEY_PREFIX_LENGTH),
      ['ingest', 'read', 'admin'],
      TEST_IDS.user,
    ],
  );

  const readonlyKeyHash = await bcrypt.hash(TEST_READONLY_API_KEY, BCRYPT_ROUNDS);
  await testDb.query(
    `INSERT INTO api_keys (id, org_id, name, key_hash, prefix, scope, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
    [
      TEST_IDS.readonlyApiKey,
      TEST_IDS.organization,
      'Read Only Test Key',
      readonlyKeyHash,
      TEST_READONLY_API_KEY.slice(0, API_KEY_PREFIX_LENGTH),
      ['read'],
      TEST_IDS.user,
    ],
  );

  await testDb.query(
    `INSERT INTO services (id, org_id, name, created_at)
     VALUES ($1, $2, $3, NOW())`,
    [TEST_IDS.service, TEST_IDS.organization, 'Test Service'],
  );

  await testDb.query(
    `INSERT INTO environments (id, service_id, name, created_at)
     VALUES ($1, $2, $3, NOW())`,
    [TEST_IDS.environment, TEST_IDS.service, 'production'],
  );

  await testDb.query(
    `INSERT INTO endpoints (id, env_id, method, path_pattern, created_at)
     VALUES ($1, $2, $3, $4, NOW())`,
    [TEST_IDS.endpoint, TEST_IDS.environment, 'GET', '/test'],
  );

  await testDb.query(
    `INSERT INTO schema_versions
       (id, endpoint_id, schema_hash, request_schema, response_schema, sample_count, is_canonical, captured_at)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, 1, true, NOW())`,
    [
      TEST_IDS.schemaVersion,
      TEST_IDS.endpoint,
      'test-schema-hash',
      JSON.stringify({ type: 'object' }),
      JSON.stringify({ '200': { type: 'object' } }),
    ],
  );

  return {
    orgId: TEST_IDS.organization,
    userId: TEST_IDS.user,
    apiKeyId: TEST_IDS.apiKey,
    serviceId: TEST_IDS.service,
    envId: TEST_IDS.environment,
    endpointId: TEST_IDS.endpoint,
    schemaVersionId: TEST_IDS.schemaVersion,
    changeEventId: TEST_IDS.changeEvent,
  };
}

// Global setup
beforeAll(async () => {
  console.log('Setting up test database...');
});

// Clean up after each test
afterEach(async () => {
  await cleanDatabase();
  await testRedis.flushdb();
});

// Global teardown
afterAll(async () => {
  await testDb.end();
  await testRedis.quit();
});

export { testDb, testRedis };
