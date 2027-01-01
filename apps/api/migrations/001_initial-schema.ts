import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  // ── Enable UUID extension ─────────────────────────────────────────────
  pgm.sql('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');
  pgm.sql('CREATE EXTENSION IF NOT EXISTS "pg_trgm"');

  // ── organizations ─────────────────────────────────────────────────────
  pgm.createTable('organizations', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'text', notNull: true },
    slug: { type: 'text', notNull: true, unique: true },
    plan: {
      type: 'text',
      notNull: true,
      default: "'free'",
      check: "plan IN ('free', 'pro', 'enterprise')",
    },
    stripe_customer_id: { type: 'text' },
    stripe_sub_id: { type: 'text' },
    billing_period_start: { type: 'timestamptz' },
    request_count_current: { type: 'int', notNull: true, default: 0 },
    service_count: { type: 'int', notNull: true, default: 0 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    deleted_at: { type: 'timestamptz' },
  });

  // ── users ─────────────────────────────────────────────────────────────
  pgm.createTable('users', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    clerk_id: { type: 'text', notNull: true, unique: true },
    email: { type: 'text', notNull: true },
    name: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ── members ───────────────────────────────────────────────────────────
  pgm.createTable('members', {
    org_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    user_id: {
      type: 'uuid',
      notNull: true,
      references: 'users',
      onDelete: 'CASCADE',
    },
    role: {
      type: 'text',
      notNull: true,
      default: "'member'",
      check: "role IN ('owner', 'admin', 'member', 'readonly')",
    },
    joined_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('members', 'members_pkey', { primaryKey: ['org_id', 'user_id'] });

  // ── api_keys ──────────────────────────────────────────────────────────
  pgm.createTable('api_keys', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    name: { type: 'text', notNull: true },
    key_hash: { type: 'text', notNull: true, unique: true },
    prefix: { type: 'text', notNull: true },
    scope: { type: 'text[]', notNull: true, default: pgm.func("ARRAY['ingest']::text[]") },
    created_by: { type: 'uuid', references: 'users' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    last_used_at: { type: 'timestamptz' },
    revoked_at: { type: 'timestamptz' },
  });
  pgm.createIndex('api_keys', 'org_id', { where: 'revoked_at IS NULL' });
  pgm.createIndex('api_keys', 'key_hash');

  // ── services ──────────────────────────────────────────────────────────
  pgm.createTable('services', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    name: { type: 'text', notNull: true },
    language: { type: 'text' },
    description: { type: 'text' },
    owner_team: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    last_seen_at: { type: 'timestamptz' },
  });
  pgm.addConstraint('services', 'services_org_name_unique', {
    unique: ['org_id', 'name'],
  });

  // ── environments ──────────────────────────────────────────────────────
  pgm.createTable('environments', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: {
      type: 'uuid',
      notNull: true,
      references: 'services',
      onDelete: 'CASCADE',
    },
    name: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('environments', 'environments_service_name_unique', {
    unique: ['service_id', 'name'],
  });

  // ── endpoints ─────────────────────────────────────────────────────────
  pgm.createTable('endpoints', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    env_id: {
      type: 'uuid',
      notNull: true,
      references: 'environments',
      onDelete: 'CASCADE',
    },
    method: { type: 'text', notNull: true },
    path_pattern: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    last_seen_at: { type: 'timestamptz' },
  });
  pgm.addConstraint('endpoints', 'endpoints_env_method_path_unique', {
    unique: ['env_id', 'method', 'path_pattern'],
  });

  // ── schema_versions ───────────────────────────────────────────────────
  pgm.createTable('schema_versions', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    endpoint_id: {
      type: 'uuid',
      notNull: true,
      references: 'endpoints',
      onDelete: 'CASCADE',
    },
    schema_hash: { type: 'text', notNull: true },
    request_schema: { type: 'jsonb', notNull: true },
    response_schema: { type: 'jsonb', notNull: true },
    sample_count: { type: 'int', notNull: true, default: 1 },
    is_canonical: { type: 'boolean', notNull: true, default: false },
    captured_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('schema_versions', ['endpoint_id', 'is_canonical']);
  pgm.createIndex('schema_versions', 'schema_hash');
  // Only one canonical per endpoint
  pgm.sql(
    'CREATE UNIQUE INDEX schema_versions_endpoint_canonical ON schema_versions(endpoint_id) WHERE is_canonical = true',
  );

  // ── change_events ─────────────────────────────────────────────────────
  pgm.createTable('change_events', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    endpoint_id: {
      type: 'uuid',
      notNull: true,
      references: 'endpoints',
      onDelete: 'CASCADE',
    },
    prev_version_id: { type: 'uuid', references: 'schema_versions' },
    next_version_id: {
      type: 'uuid',
      notNull: true,
      references: 'schema_versions',
    },
    changes: { type: 'jsonb', notNull: true },
    severity_max: { type: 'text', notNull: true },
    has_breaking: { type: 'boolean', notNull: true, default: false },
    detected_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    acknowledged_at: { type: 'timestamptz' },
    acknowledged_by: { type: 'uuid', references: 'users' },
    snoozed_until: { type: 'timestamptz' },
  });
  pgm.createIndex('change_events', ['endpoint_id', { name: 'detected_at', sort: 'DESC' }]);
  pgm.sql(
    "CREATE INDEX change_events_breaking ON change_events(has_breaking, detected_at DESC) WHERE acknowledged_at IS NULL",
  );
  pgm.sql('CREATE INDEX change_events_detected ON change_events(detected_at DESC)');
  pgm.sql('CREATE INDEX change_events_changes_gin ON change_events USING GIN (changes)');

  // ── alert_rules ───────────────────────────────────────────────────────
  pgm.createTable('alert_rules', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    channel: { type: 'text', notNull: true },
    config: { type: 'jsonb', notNull: true },
    min_severity: { type: 'text', notNull: true, default: "'critical'" },
    enabled: { type: 'boolean', notNull: true, default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ── alert_deliveries ──────────────────────────────────────────────────
  pgm.createTable('alert_deliveries', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    rule_id: {
      type: 'uuid',
      notNull: true,
      references: 'alert_rules',
      onDelete: 'CASCADE',
    },
    change_event_id: {
      type: 'uuid',
      notNull: true,
      references: 'change_events',
      onDelete: 'CASCADE',
    },
    status: { type: 'text', notNull: true, default: "'pending'" },
    attempt_count: { type: 'int', notNull: true, default: 0 },
    last_error: { type: 'text' },
    sent_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ── usage_records ─────────────────────────────────────────────────────
  pgm.createTable('usage_records', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    month: { type: 'date', notNull: true },
    requests: { type: 'bigint', notNull: true, default: 0 },
    services: { type: 'int', notNull: true, default: 0 },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('usage_records', 'usage_records_org_month_unique', {
    unique: ['org_id', 'month'],
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('usage_records', { cascade: true });
  pgm.dropTable('alert_deliveries', { cascade: true });
  pgm.dropTable('alert_rules', { cascade: true });
  pgm.dropTable('change_events', { cascade: true });
  pgm.dropTable('schema_versions', { cascade: true });
  pgm.dropTable('endpoints', { cascade: true });
  pgm.dropTable('environments', { cascade: true });
  pgm.dropTable('services', { cascade: true });
  pgm.dropTable('api_keys', { cascade: true });
  pgm.dropTable('members', { cascade: true });
  pgm.dropTable('users', { cascade: true });
  pgm.dropTable('organizations', { cascade: true });
}
