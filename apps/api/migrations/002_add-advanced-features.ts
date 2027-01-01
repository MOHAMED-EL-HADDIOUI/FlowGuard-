import type { MigrationBuilder } from 'node-pg-migrate';

/**
 * Migration: Add audit logging tables and webhook secrets
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
  // ── Webhook Secrets ────────────────────────────────────────────────────────
  pgm.createTable('webhook_secrets', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    secret_hash: { type: 'text', notNull: true },
    prefix: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    rotated_at: { type: 'timestamptz' },
    revoked_at: { type: 'timestamptz' },
  });
  pgm.createIndex('webhook_secrets', ['org_id'], { where: 'revoked_at IS NULL' });

  // ── Audit Logs ─────────────────────────────────────────────────────────────
  pgm.createTable('audit_logs', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    user_id: { type: 'uuid', references: 'users' },
    api_key_id: { type: 'uuid', references: 'api_keys' },
    action: { type: 'text', notNull: true },
    resource_type: { type: 'text', notNull: true },
    resource_id: { type: 'uuid' },
    details: { type: 'jsonb' },
    ip_address: { type: 'text' },
    user_agent: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('audit_logs', ['org_id', 'created_at']);
  pgm.createIndex('audit_logs', ['user_id', 'created_at']);
  pgm.createIndex('audit_logs', ['resource_type', 'resource_id']);
  pgm.createIndex('audit_logs', ['action']);

  // ── Service Health Scores ──────────────────────────────────────────────────
  pgm.createTable('health_scores', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: {
      type: 'uuid',
      notNull: true,
      references: 'services',
      onDelete: 'CASCADE',
    },
    score: { type: 'int', notNull: true, check: 'score >= 0 AND score <= 100' },
    factors: { type: 'jsonb', notNull: true },
    calculated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('health_scores', ['service_id', 'calculated_at']);

  // ── Custom Diff Rules ──────────────────────────────────────────────────────
  pgm.createTable('diff_rules', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: {
      type: 'uuid',
      notNull: true,
      references: 'organizations',
      onDelete: 'CASCADE',
    },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    description: { type: 'text' },
    rule_type: { type: 'text', notNull: true }, // 'field_pattern', 'path_pattern', 'custom'
    pattern: { type: 'text', notNull: true },
    severity_override: { type: 'text' },
    enabled: { type: 'boolean', notNull: true, default: true },
    created_by: { type: 'uuid', references: 'users' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('diff_rules', ['org_id']);
  pgm.createIndex('diff_rules', ['service_id']);

  // ── Changelog Entries ──────────────────────────────────────────────────────
  pgm.createTable('changelog_entries', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: {
      type: 'uuid',
      notNull: true,
      references: 'services',
      onDelete: 'CASCADE',
    },
    version: { type: 'text', notNull: true },
    title: { type: 'text', notNull: true },
    description: { type: 'text' },
    changes: { type: 'jsonb', notNull: true },
    published: { type: 'boolean', notNull: true, default: false },
    published_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('changelog_entries', ['service_id', 'published_at']);

  // ── Add columns to existing tables ─────────────────────────────────────────
  pgm.addColumn('organizations', {
    webhook_secret_rotated_at: { type: 'timestamptz' },
  });

  pgm.addColumn('change_events', {
    changelog_entry_id: { type: 'uuid', references: 'changelog_entries' },
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('changelog_entries', { cascade: true });
  pgm.dropTable('diff_rules', { cascade: true });
  pgm.dropTable('health_scores', { cascade: true });
  pgm.dropTable('audit_logs', { cascade: true });
  pgm.dropTable('webhook_secrets', { cascade: true });

  pgm.dropColumn('organizations', 'webhook_secret_rotated_at');
  pgm.dropColumn('change_events', 'changelog_entry_id');
}
