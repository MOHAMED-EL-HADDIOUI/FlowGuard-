import type { MigrationBuilder } from 'node-pg-migrate';

/**
 * Migration: Add 30+ new features tables
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
  // ── AI/ML Features ────────────────────────────────────────────────────────
  pgm.createTable('ai_predictions', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    prediction_type: { type: 'text', notNull: true },
    prediction_data: { type: 'jsonb', notNull: true },
    confidence_score: { type: 'numeric', check: 'confidence_score >= 0 AND confidence_score <= 1' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('ai_predictions', ['service_id', 'created_at']);

  // ── GraphQL Support ──────────────────────────────────────────────────────
  pgm.createTable('graphql_operations', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    env: { type: 'text', notNull: true },
    operation_type: { type: 'text', notNull: true },
    operation_name: { type: 'text', notNull: true },
    fields: { type: 'jsonb', notNull: true },
    query_hash: { type: 'text', notNull: true },
    sample_count: { type: 'int', default: 1 },
    last_seen: { type: 'timestamptz', default: pgm.func('now()') },
    captured_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('graphql_operations', ['service_id', 'operation_type']);
  pgm.createIndex('graphql_operations', ['query_hash'], { unique: true });

  // ── gRPC Support ─────────────────────────────────────────────────────────
  pgm.createTable('grpc_methods', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    service_name: { type: 'text', notNull: true },
    env: { type: 'text', notNull: true },
    package: { type: 'text', notNull: true },
    method_name: { type: 'text', notNull: true },
    request_type: { type: 'text', notNull: true },
    response_type: { type: 'text', notNull: true },
    request_schema: { type: 'jsonb' },
    response_schema: { type: 'jsonb' },
    sample_count: { type: 'int', default: 1 },
    last_seen: { type: 'timestamptz', default: pgm.func('now()') },
    captured_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('grpc_methods', ['service_id', 'package']);

  // ── API Versioning ───────────────────────────────────────────────────────
  pgm.createTable('api_versions', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    version: { type: 'text', notNull: true },
    description: { type: 'text' },
    changes: { type: 'jsonb', default: '[]' },
    status: { type: 'text', default: 'active', check: "status IN ('active', 'deprecated', 'sunset_scheduled', 'sunset')" },
    sunset_date: { type: 'timestamptz' },
    migration_guide: { type: 'text' },
    replacement_version: { type: 'text' },
    deprecated_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('api_versions', ['service_id', 'status']);

  // ── SLA Definitions ──────────────────────────────────────────────────────
  pgm.createTable('sla_definitions', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    metrics: { type: 'jsonb', notNull: true },
    thresholds: { type: 'jsonb', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  pgm.createTable('sla_compliance_history', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    sla_id: { type: 'uuid', references: 'sla_definitions', onDelete: 'CASCADE' },
    period_start: { type: 'timestamptz', notNull: true },
    period_end: { type: 'timestamptz', notNull: true },
    compliance_score: { type: 'numeric' },
    metrics_actual: { type: 'jsonb' },
    breached: { type: 'boolean', default: false },
  });
  pgm.createIndex('sla_compliance_history', ['sla_id', 'period_start']);

  pgm.createTable('sla_breaches', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    sla_id: { type: 'uuid', references: 'sla_definitions', onDelete: 'CASCADE' },
    type: { type: 'text', notNull: true },
    severity: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true },
    start_time: { type: 'timestamptz', notNull: true },
    end_time: { type: 'timestamptz' },
    resolved_at: { type: 'timestamptz' },
  });

  pgm.createTable('sla_notifications', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    breach_id: { type: 'uuid', references: 'sla_breaches', onDelete: 'CASCADE' },
    channel: { type: 'text', notNull: true },
    status: { type: 'text', default: 'pending' },
    sent_at: { type: 'timestamptz' },
  });

  // ── Scheduled Notifications ──────────────────────────────────────────────
  pgm.createTable('scheduled_notifications', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    version_id: { type: 'uuid', references: 'api_versions', onDelete: 'CASCADE' },
    notify_date: { type: 'timestamptz', notNull: true },
    message: { type: 'text', notNull: true },
    sent: { type: 'boolean', default: false },
    sent_at: { type: 'timestamptz' },
  });
  pgm.createIndex('scheduled_notifications', ['notify_date'], { where: 'sent = false' });

  // ── Collaboration Features ───────────────────────────────────────────────
  pgm.createTable('change_comments', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    change_event_id: { type: 'uuid', references: 'change_events', onDelete: 'CASCADE' },
    parent_id: { type: 'uuid', references: 'change_comments', onDelete: 'CASCADE' },
    user_id: { type: 'uuid', references: 'users' },
    content: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', default: pgm.func('now()') },
  });
  pgm.createIndex('change_comments', ['change_event_id']);

  pgm.createTable('change_approvals', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    change_event_id: { type: 'uuid', references: 'change_events', onDelete: 'CASCADE' },
    approver_id: { type: 'uuid', references: 'users' },
    status: { type: 'text', notNull: true, default: 'pending', check: "status IN ('pending', 'approved', 'rejected')" },
    comment: { type: 'text' },
    requested_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    decided_at: { type: 'timestamptz' },
  });
  pgm.createIndex('change_approvals', ['change_event_id', 'approver_id'], { unique: true });

  pgm.createTable('teams', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    description: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  pgm.createTable('team_members', {
    team_id: { type: 'uuid', references: 'teams', onDelete: 'CASCADE' },
    user_id: { type: 'uuid', references: 'users', onDelete: 'CASCADE' },
    joined_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('team_members', 'team_members_pkey', { primaryKey: ['team_id', 'user_id'] });

  // ── Integration Webhooks ─────────────────────────────────────────────────
  pgm.createTable('integrations', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    type: { type: 'text', notNull: true }, // github, gitlab, jira, slack, pagerduty
    name: { type: 'text', notNull: true },
    config: { type: 'jsonb', notNull: true },
    enabled: { type: 'boolean', default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ── Rate Limiting per Consumer ───────────────────────────────────────────
  pgm.createTable('consumer_rate_limits', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    consumer_id: { type: 'text', notNull: true },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    limit_per_minute: { type: 'int', notNull: true },
    limit_per_day: { type: 'bigint' },
    current_minute_count: { type: 'int', default: 0 },
    current_day_count: { type: 'bigint', default: 0 },
    reset_minute_at: { type: 'timestamptz' },
    reset_day_at: { type: 'timestamptz' },
  });
  pgm.createIndex('consumer_rate_limits', ['consumer_id', 'service_id']);

  // ── Contract Drift Detection ─────────────────────────────────────────────
  pgm.createTable('contract_drift', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    endpoint_id: { type: 'uuid', references: 'endpoints', onDelete: 'CASCADE' },
    expected_schema: { type: 'jsonb', notNull: true },
    actual_schema: { type: 'jsonb', notNull: true },
    drift_score: { type: 'numeric', notNull: true },
    detected_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ── Feature Flags ────────────────────────────────────────────────────────
  pgm.createTable('feature_flags', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    description: { type: 'text' },
    enabled: { type: 'boolean', default: false },
    rollout_percentage: { type: 'int', default: 100, check: 'rollout_percentage >= 0 AND rollout_percentage <= 100' },
    target_services: { type: 'uuid[]' },
    metadata: { type: 'jsonb' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ── API Cost Analysis ────────────────────────────────────────────────────
  pgm.createTable('api_cost_configs', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    cost_per_request: { type: 'numeric', default: 0 },
    cost_per_mb: { type: 'numeric', default: 0 },
    currency: { type: 'text', default: 'USD' },
  });

  pgm.createTable('api_cost_records', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    date: { type: 'date', notNull: true },
    request_count: { type: 'bigint', notNull: true },
    data_transfer_mb: { type: 'numeric', default: 0 },
    total_cost: { type: 'numeric', notNull: true },
  });
  pgm.createIndex('api_cost_records', ['service_id', 'date']);

  // ── SDK Generator Templates ──────────────────────────────────────────────
  pgm.createTable('sdk_templates', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    language: { type: 'text', notNull: true },
    template: { type: 'text', notNull: true },
    version: { type: 'text', notNull: true },
  });

  // ── A/B Testing ──────────────────────────────────────────────────────────
  pgm.createTable('ab_tests', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    variant_a: { type: 'jsonb', notNull: true },
    variant_b: { type: 'jsonb', notNull: true },
    traffic_split: { type: 'int', default: 50 },
    status: { type: 'text', default: 'draft' },
    started_at: { type: 'timestamptz' },
    ended_at: { type: 'timestamptz' },
  });

  // ── Canary Deployments ───────────────────────────────────────────────────
  pgm.createTable('canary_deployments', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    from_version: { type: 'text', notNull: true },
    to_version: { type: 'text', notNull: true },
    traffic_percentage: { type: 'int', default: 0 },
    status: { type: 'text', default: 'pending' },
    metrics: { type: 'jsonb' },
    started_at: { type: 'timestamptz' },
    completed_at: { type: 'timestamptz' },
  });

  // ── API Marketplace ──────────────────────────────────────────────────────
  pgm.createTable('api_listings', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    title: { type: 'text', notNull: true },
    description: { type: 'text' },
    category: { type: 'text' },
    visibility: { type: 'text', default: 'private', check: "visibility IN ('private', 'internal', 'public')" },
    documentation_url: { type: 'text' },
    pricing_tier: { type: 'jsonb' },
    published: { type: 'boolean', default: false },
    published_at: { type: 'timestamptz' },
  });

  // Add columns to existing tables
  pgm.addColumn('services', {
    api_gateway_id: { type: 'text' },
    kubernetes_namespace: { type: 'text' },
  });

  pgm.addColumn('endpoints', {
    description: { type: 'text' },
    deprecated: { type: 'boolean', default: false },
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  // Drop all new tables
  const tables = [
    'api_listings',
    'canary_deployments',
    'ab_tests',
    'sdk_templates',
    'api_cost_records',
    'api_cost_configs',
    'feature_flags',
    'contract_drift',
    'consumer_rate_limits',
    'integrations',
    'team_members',
    'teams',
    'change_approvals',
    'change_comments',
    'scheduled_notifications',
    'sla_notifications',
    'sla_breaches',
    'sla_compliance_history',
    'sla_definitions',
    'api_versions',
    'grpc_methods',
    'graphql_operations',
    'ai_predictions',
  ];

  for (const table of tables) {
    pgm.dropTable(table, { cascade: true });
  }

  // Remove added columns
  pgm.dropColumn('services', 'api_gateway_id');
  pgm.dropColumn('services', 'kubernetes_namespace');
  pgm.dropColumn('endpoints', 'description');
  pgm.dropColumn('endpoints', 'deprecated');
}
