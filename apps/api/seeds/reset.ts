import pg from 'pg';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://flowguard:flowguard@localhost:5432/flowguard_dev';

async function reset() {
  const pool = new pg.Pool({ connectionString: DATABASE_URL });

  try {
    console.log('🗑️  Dropping all tables...');
    await pool.query(`
      DROP TABLE IF EXISTS usage_records CASCADE;
      DROP TABLE IF EXISTS alert_deliveries CASCADE;
      DROP TABLE IF EXISTS alert_rules CASCADE;
      DROP TABLE IF EXISTS change_events CASCADE;
      DROP TABLE IF EXISTS schema_versions CASCADE;
      DROP TABLE IF EXISTS endpoints CASCADE;
      DROP TABLE IF EXISTS environments CASCADE;
      DROP TABLE IF EXISTS services CASCADE;
      DROP TABLE IF EXISTS api_keys CASCADE;
      DROP TABLE IF EXISTS members CASCADE;
      DROP TABLE IF EXISTS users CASCADE;
      DROP TABLE IF EXISTS organizations CASCADE;
      DROP TABLE IF EXISTS pgmigrations CASCADE;
    `);
    console.log('✅ All tables dropped. Run db:migrate and db:seed to rebuild.');
  } catch (err) {
    console.error('❌ Reset failed:', err);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

reset();
