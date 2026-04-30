import { beforeAll, afterAll, afterEach } from 'vitest';
import { build } from '../src/app.js';
import { Pool } from 'pg';
import Redis from 'ioredis';

// Test database connection
const testDb = new Pool({
  connectionString: process.env.TEST_DATABASE_URL || 'postgresql://flowguard:flowguard@localhost:5432/flowguard_test',
  max: 5,
});

// Test Redis connection
const testRedis = new Redis(process.env.TEST_REDIS_URL || 'redis://localhost:6379/1');

// Build Fastify app for testing
export async function buildTestApp() {
  const app = await build({
    logger: false, // Disable logging in tests
  });
  return app;
}

// Clean database before each test
export async function cleanDatabase() {
  await testDb.query('TRUNCATE TABLE organizations, users, members, api_keys, services, environments, endpoints, schema_versions, change_events, alert_rules, alert_deliveries, usage_records, audit_logs, health_scores CASCADE');
}

// Seed test data
export async function seedTestData() {
  // Create test organization
  const orgResult = await testDb.query(
    `INSERT INTO organizations (id, name, plan, created_at)
     VALUES ($1, $2, $3, NOW())
     RETURNING id`,
    ['org_test_001', 'Test Organization', 'pro']
  );

  // Create test user
  await testDb.query(
    `INSERT INTO users (id, clerk_user_id, email, name, created_at)
     VALUES ($1, $2, $3, $4, NOW())`,
    ['usr_test_001', 'clerk_test_001', 'test@example.com', 'Test User']
  );

  // Create test member
  await testDb.query(
    `INSERT INTO members (organization_id, user_id, role, created_at)
     VALUES ($1, $2, $3, NOW())`,
    ['org_test_001', 'usr_test_001', 'owner']
  );

  // Create test API key
  const apiKeyHash = '$2b$10$abcdefghijklmnopqrstuv'; // bcrypt hash of "test_key"
  await testDb.query(
    `INSERT INTO api_keys (id, organization_id, name, key_prefix, key_hash, scopes, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
    ['key_test_001', 'org_test_001', 'Test Key', 'fg_test_abc', apiKeyHash, ['ingest', 'read']]
  );

  // Create test service
  await testDb.query(
    `INSERT INTO services (id, organization_id, name, created_at)
     VALUES ($1, $2, $3, NOW())`,
    ['svc_test_001', 'org_test_001', 'Test Service']
  );

  // Create test environment
  await testDb.query(
    `INSERT INTO environments (id, service_id, name, created_at)
     VALUES ($1, $2, $3, NOW())`,
    ['env_test_001', 'svc_test_001', 'production']
  );

  return {
    orgId: 'org_test_001',
    userId: 'usr_test_001',
    apiKeyId: 'key_test_001',
    serviceId: 'svc_test_001',
    envId: 'env_test_001',
  };
}

// Global setup
beforeAll(async () => {
  // Run migrations on test database
  // Note: In production, use a proper migration runner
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
