import pg from 'pg';
import bcrypt from 'bcrypt';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://flowguard:flowguard@localhost:5432/flowguard_dev';

async function seed() {
  const pool = new pg.Pool({ connectionString: DATABASE_URL });

  try {
    console.log('🌱 Seeding database...');

    // ── Organization ──────────────────────────────────────────────────
    const orgResult = await pool.query(
      `INSERT INTO organizations (name, slug, plan)
       VALUES ('Acme Corp', 'acme-corp', 'pro')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
    );
    const orgId = orgResult.rows[0].id;
    console.log(`  ✓ Organization: ${orgId}`);

    // ── User ──────────────────────────────────────────────────────────
    const userResult = await pool.query(
      `INSERT INTO users (clerk_id, email, name)
       VALUES ('dev_user_001', 'admin@acme.com', 'Admin User')
       ON CONFLICT (clerk_id) DO UPDATE SET email = EXCLUDED.email
       RETURNING id`,
    );
    const userId = userResult.rows[0].id;
    console.log(`  ✓ User: ${userId}`);

    // ── Member ────────────────────────────────────────────────────────
    await pool.query(
      `INSERT INTO members (org_id, user_id, role)
       VALUES ($1, $2, 'owner')
       ON CONFLICT (org_id, user_id) DO NOTHING`,
      [orgId, userId],
    );
    console.log(`  ✓ Member linked`);

    // ── API Key ───────────────────────────────────────────────────────
    // Create a known dev API key: fg_live_dev_test_key_12345678
    const rawKey = 'fg_live_dev_test_key_12345678';
    const keyHash = await bcrypt.hash(rawKey, 12);
    const prefix = rawKey.substring(0, 12);

    await pool.query(
      `INSERT INTO api_keys (org_id, name, key_hash, prefix, scope, created_by)
       VALUES ($1, 'Dev Test Key', $2, $3, ARRAY['ingest', 'read', 'admin'], $4)
       ON CONFLICT (key_hash) DO NOTHING`,
      [orgId, keyHash, prefix, userId],
    );
    console.log(`  ✓ API Key: ${prefix}... (full: ${rawKey})`);

    // ── Services ──────────────────────────────────────────────────────
    const svc1Result = await pool.query(
      `INSERT INTO services (org_id, name, language, description)
       VALUES ($1, 'user-service', 'node', 'User management API')
       ON CONFLICT (org_id, name) DO UPDATE SET description = EXCLUDED.description
       RETURNING id`,
      [orgId],
    );
    const svc1Id = svc1Result.rows[0].id;

    const svc2Result = await pool.query(
      `INSERT INTO services (org_id, name, language, description)
       VALUES ($1, 'order-service', 'node', 'Order processing API')
       ON CONFLICT (org_id, name) DO UPDATE SET description = EXCLUDED.description
       RETURNING id`,
      [orgId],
    );
    const svc2Id = svc2Result.rows[0].id;
    console.log(`  ✓ Services: ${svc1Id}, ${svc2Id}`);

    // ── Environments ──────────────────────────────────────────────────
    const env1Result = await pool.query(
      `INSERT INTO environments (service_id, name)
       VALUES ($1, 'production')
       ON CONFLICT (service_id, name) DO NOTHING
       RETURNING id`,
      [svc1Id],
    );
    const env1Id = env1Result.rows[0]?.id;

    const env2Result = await pool.query(
      `INSERT INTO environments (service_id, name)
       VALUES ($1, 'production')
       ON CONFLICT (service_id, name) DO NOTHING
       RETURNING id`,
      [svc2Id],
    );
    const env2Id = env2Result.rows[0]?.id;

    if (env1Id) {
      // ── Endpoints ─────────────────────────────────────────────────
      const ep1Result = await pool.query(
        `INSERT INTO endpoints (env_id, method, path_pattern)
         VALUES ($1, 'GET', '/users/:id')
         ON CONFLICT (env_id, method, path_pattern) DO NOTHING
         RETURNING id`,
        [env1Id],
      );
      const ep1Id = ep1Result.rows[0]?.id;

      if (ep1Id) {
        // ── Schema Version ──────────────────────────────────────────
        const schema = {
          type: 'object',
          required: ['id', 'name', 'email'],
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            email: { type: 'string' },
          },
        };
        await pool.query(
          `INSERT INTO schema_versions (endpoint_id, schema_hash, request_schema, response_schema, is_canonical)
           VALUES ($1, 'seed_hash_001', '{}', $2, true)`,
          [ep1Id, JSON.stringify({ '200': schema })],
        );
        console.log(`  ✓ Schema version seeded for GET /users/:id`);
      }
    }

    // ── Usage Record ────────────────────────────────────────────────
    const currentMonth = new Date();
    currentMonth.setDate(1);
    currentMonth.setHours(0, 0, 0, 0);

    await pool.query(
      `INSERT INTO usage_records (org_id, month, requests, services)
       VALUES ($1, $2, 1500, 2)
       ON CONFLICT (org_id, month) DO UPDATE SET requests = EXCLUDED.requests`,
      [orgId, currentMonth.toISOString().split('T')[0]],
    );
    console.log(`  ✓ Usage record seeded`);

    console.log('\n✅ Seed completed successfully!');
    console.log(`\n📋 Test API Key: ${rawKey}`);
  } catch (err) {
    console.error('❌ Seed failed:', err);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

seed();
