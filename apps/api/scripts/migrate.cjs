'use strict';

const { spawnSync } = require('node:child_process');
const { Client } = require('pg');

const legacyNames = [
  ['002-add-advanced-features', '002_add-advanced-features'],
  ['003-add-30-features', '003_add-30-features'],
  ['004-add-50-features-massive', '004_add-50-features-massive'],
];

async function reconcileMigrationHistory() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL must be set before running database migrations.');
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    await client.query('BEGIN');
    const result = await client.query(
      "SELECT to_regclass('public.pgmigrations') AS migration_table"
    );

    if (result.rows[0]?.migration_table) {
      for (const [legacyName, canonicalName] of legacyNames) {
        // If the corrected name already exists, remove the duplicate legacy
        // record. Otherwise rename the existing record so applied migrations
        // remain applied after the filename correction.
        await client.query(
          `DELETE FROM public.pgmigrations AS legacy
           WHERE legacy.name = $1
             AND EXISTS (
               SELECT 1 FROM public.pgmigrations AS canonical
               WHERE canonical.name = $2
             )`,
          [legacyName, canonicalName]
        );

        await client.query(
          'UPDATE public.pgmigrations SET name = $2 WHERE name = $1',
          [legacyName, canonicalName]
        );
      }
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

async function main() {
  const action = process.argv[2] || 'up';
  if (!['up', 'down', 'redo'].includes(action)) {
    throw new Error(`Unsupported migration action: ${action}`);
  }

  await reconcileMigrationHistory();

  const executable =
    process.platform === 'win32' ? 'node-pg-migrate.cmd' : 'node-pg-migrate';
  const args = [
    '--database-url-var', 'DATABASE_URL',
    '--migrations-dir', 'migrations',
    '--tsconfig', 'tsconfig.json',
    '--tsx',
    action,
  ];

  const result = spawnSync(executable, args, {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
  });

  if (result.error) {
    throw result.error;
  }
  if (result.signal) {
    throw new Error(`node-pg-migrate terminated with signal ${result.signal}`);
  }

  process.exitCode = result.status ?? 1;
}

main().catch((error) => {
  console.error('Database migration failed:', error);
  process.exitCode = 1;
});
