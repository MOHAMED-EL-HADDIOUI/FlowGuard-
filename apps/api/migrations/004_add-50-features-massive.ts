import type { MigrationBuilder } from 'node-pg-migrate';

/**
 * Migration: Add 50+ new features and database tables
 * This migration significantly expands FlowGuard capabilities
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
  // ───────────────────────────────────────────────────────────────────────────
  // SECURITY FEATURES
  // ───────────────────────────────────────────────────────────────────────────

  // Security Events Log
  pgm.createTable('security_events', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    event_type: { type: 'text', notNull: true },
    severity: { type: 'text', default: 'info' },
    details: { type: 'jsonb', notNull: true },
    ip_address: { type: 'text' },
    user_agent: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('security_events', ['org_id', 'created_at']);
  pgm.createIndex('security_events', ['event_type']);

  // Security Policies
  pgm.createTable('security_policies', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE', unique: true },
    policies: { type: 'jsonb', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', default: pgm.func('now()') },
  });

  // Secret Scans
  pgm.createTable('secret_scans', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    endpoint_id: { type: 'uuid', references: 'endpoints', onDelete: 'CASCADE' },
    secret_type: { type: 'text', notNull: true },
    location: { type: 'text', notNull: true },
    severity: { type: 'text', notNull: true },
    masked_value: { type: 'text' },
    resolved: { type: 'boolean', default: false },
    resolved_at: { type: 'timestamptz' },
    detected_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('secret_scans', ['service_id', 'resolved']);

  // Threat Detections
  pgm.createTable('threat_detections', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    threat_type: { type: 'text', notNull: true },
    severity: { type: 'text', notNull: true },
    source_ip: { type: 'text' },
    details: { type: 'jsonb', notNull: true },
    mitigated: { type: 'boolean', default: false },
    mitigated_at: { type: 'timestamptz' },
    detected_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('threat_detections', ['org_id', 'detected_at']);

  // ───────────────────────────────────────────────────────────────────────────
  // API GATEWAY & PROXY
  // ───────────────────────────────────────────────────────────────────────────

  // Gateway Configs
  pgm.createTable('gateway_configs', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    provider: { type: 'text', notNull: true }, // kong, apigee, aws, azure
    config: { type: 'jsonb', notNull: true },
    enabled: { type: 'boolean', default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Gateway Routes
  pgm.createTable('gateway_routes', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    gateway_id: { type: 'uuid', references: 'gateway_configs', onDelete: 'CASCADE' },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    path_prefix: { type: 'text', notNull: true },
    strip_prefix: { type: 'boolean', default: false },
    rate_limit: { type: 'int' },
    timeout_ms: { type: 'int' },
    retry_count: { type: 'int', default: 3 },
  });
  pgm.createIndex('gateway_routes', ['gateway_id']);

  // Proxy Logs
  pgm.createTable('proxy_logs', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    gateway_id: { type: 'uuid', references: 'gateway_configs' },
    request_id: { type: 'text', notNull: true },
    method: { type: 'text', notNull: true },
    path: { type: 'text', notNull: true },
    status_code: { type: 'int', notNull: true },
    latency_ms: { type: 'int', notNull: true },
    request_size: { type: 'bigint' },
    response_size: { type: 'bigint' },
    client_ip: { type: 'text' },
    timestamp: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('proxy_logs', ['gateway_id', 'timestamp']);

  // ───────────────────────────────────────────────────────────────────────────
  // ADVANCED ANALYTICS & BI
  // ───────────────────────────────────────────────────────────────────────────

  // Analytics Events
  pgm.createTable('analytics_events', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    event_type: { type: 'text', notNull: true },
    event_data: { type: 'jsonb', notNull: true },
    timestamp: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('analytics_events', ['org_id', 'timestamp']);
  pgm.createIndex('analytics_events', ['event_type']);

  // Custom Dashboards
  pgm.createTable('custom_dashboards', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    description: { type: 'text' },
    layout: { type: 'jsonb', notNull: true },
    widgets: { type: 'jsonb', notNull: true },
    is_public: { type: 'boolean', default: false },
    created_by: { type: 'uuid', references: 'users' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Reports
  pgm.createTable('reports', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    type: { type: 'text', notNull: true }, // weekly, monthly, custom
    config: { type: 'jsonb', notNull: true },
    schedule: { type: 'text' }, // cron expression
    recipients: { type: 'text[]' },
    last_generated: { type: 'timestamptz' },
    next_run: { type: 'timestamptz' },
    enabled: { type: 'boolean', default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Report Executions
  pgm.createTable('report_executions', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    report_id: { type: 'uuid', references: 'reports', onDelete: 'CASCADE' },
    status: { type: 'text', default: 'pending' },
    output_url: { type: 'text' },
    error_message: { type: 'text' },
    started_at: { type: 'timestamptz' },
    completed_at: { type: 'timestamptz' },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // WORKFLOW AUTOMATION
  // ───────────────────────────────────────────────────────────────────────────

  // Workflows
  pgm.createTable('workflows', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    description: { type: 'text' },
    trigger_type: { type: 'text', notNull: true }, // webhook, schedule, event
    trigger_config: { type: 'jsonb', notNull: true },
    actions: { type: 'jsonb', notNull: true },
    enabled: { type: 'boolean', default: true },
    created_by: { type: 'uuid', references: 'users' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Workflow Executions
  pgm.createTable('workflow_executions', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    workflow_id: { type: 'uuid', references: 'workflows', onDelete: 'CASCADE' },
    status: { type: 'text', default: 'running' },
    input_data: { type: 'jsonb' },
    output_data: { type: 'jsonb' },
    error_message: { type: 'text' },
    started_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    completed_at: { type: 'timestamptz' },
  });
  pgm.createIndex('workflow_executions', ['workflow_id', 'started_at']);

  // Webhooks (Outbound)
  pgm.createTable('outbound_webhooks', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    url: { type: 'text', notNull: true },
    secret: { type: 'text', notNull: true },
    events: { type: 'text[]', notNull: true },
    active: { type: 'boolean', default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Webhook Deliveries
  pgm.createTable('webhook_deliveries', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    webhook_id: { type: 'uuid', references: 'outbound_webhooks', onDelete: 'CASCADE' },
    event_type: { type: 'text', notNull: true },
    payload: { type: 'jsonb', notNull: true },
    status: { type: 'text', default: 'pending' },
    response_code: { type: 'int' },
    response_body: { type: 'text' },
    attempt_count: { type: 'int', default: 0 },
    next_retry: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // COMPLIANCE & GOVERNANCE
  // ───────────────────────────────────────────────────────────────────────────

  // Compliance Frameworks
  pgm.createTable('compliance_frameworks', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    framework: { type: 'text', notNull: true }, // SOC2, GDPR, HIPAA, PCI-DSS
    controls: { type: 'jsonb', notNull: true },
    status: { type: 'text', default: 'in_progress' },
    last_audit: { type: 'timestamptz' },
    next_audit: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Compliance Evidence
  pgm.createTable('compliance_evidence', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    framework_id: { type: 'uuid', references: 'compliance_frameworks', onDelete: 'CASCADE' },
    control_id: { type: 'text', notNull: true },
    evidence_type: { type: 'text', notNull: true },
    evidence_data: { type: 'jsonb', notNull: true },
    collected_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('compliance_evidence', ['framework_id']);

  // Data Retention Policies
  pgm.createTable('retention_policies', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    resource_type: { type: 'text', notNull: true },
    retention_days: { type: 'int', notNull: true },
    action: { type: 'text', default: 'delete' }, // delete, archive
    enabled: { type: 'boolean', default: true },
  });

  // Data Processing Records (GDPR)
  pgm.createTable('data_processing_records', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    subject_type: { type: 'text', notNull: true },
    data_categories: { type: 'text[]', notNull: true },
    purpose: { type: 'text', notNull: true },
    legal_basis: { type: 'text', notNull: true },
    retention_period: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // INTEGRATIONS (20+ platforms)
  // ───────────────────────────────────────────────────────────────────────────

  // Integration Connections
  pgm.createTable('integration_connections', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    platform: { type: 'text', notNull: true },
    name: { type: 'text', notNull: true },
    credentials: { type: 'jsonb', notNull: true },
    status: { type: 'text', default: 'active' },
    last_sync: { type: 'timestamptz' },
    sync_interval: { type: 'int', default: 300 }, // seconds
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('integration_connections', ['org_id', 'platform']);

  // Integration Mappings
  pgm.createTable('integration_mappings', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    connection_id: { type: 'uuid', references: 'integration_connections', onDelete: 'CASCADE' },
    source_entity: { type: 'text', notNull: true },
    target_entity: { type: 'text', notNull: true },
    field_mappings: { type: 'jsonb', notNull: true },
  });

  // Integration Sync Logs
  pgm.createTable('integration_sync_logs', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    connection_id: { type: 'uuid', references: 'integration_connections', onDelete: 'CASCADE' },
    status: { type: 'text', notNull: true },
    records_synced: { type: 'int', default: 0 },
    error_message: { type: 'text' },
    started_at: { type: 'timestamptz', notNull: true },
    completed_at: { type: 'timestamptz' },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // PERFORMANCE OPTIMIZATION
  // ───────────────────────────────────────────────────────────────────────────

  // Query Cache
  pgm.createTable('query_cache', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    query_hash: { type: 'text', notNull: true, unique: true },
    query_result: { type: 'jsonb', notNull: true },
    expires_at: { type: 'timestamptz', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('query_cache', ['expires_at']);

  // Performance Metrics
  pgm.createTable('performance_metrics', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    metric_type: { type: 'text', notNull: true },
    metric_name: { type: 'text', notNull: true },
    metric_value: { type: 'numeric', notNull: true },
    unit: { type: 'text' },
    dimensions: { type: 'jsonb' },
    timestamp: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('performance_metrics', ['service_id', 'timestamp']);
  pgm.createIndex('performance_metrics', ['metric_type', 'timestamp']);

  // Query Performance
  pgm.createTable('query_performance', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    query_hash: { type: 'text', notNull: true },
    query_text: { type: 'text' },
    execution_time_ms: { type: 'numeric', notNull: true },
    rows_affected: { type: 'int' },
    executed_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('query_performance', ['query_hash', 'executed_at']);

  // ───────────────────────────────────────────────────────────────────────────
  // DATA EXPORT & IMPORT
  // ───────────────────────────────────────────────────────────────────────────

  // Export Jobs
  pgm.createTable('export_jobs', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    export_type: { type: 'text', notNull: true },
    format: { type: 'text', default: 'json' },
    filters: { type: 'jsonb' },
    status: { type: 'text', default: 'pending' },
    output_url: { type: 'text' },
    file_size: { type: 'bigint' },
    created_by: { type: 'uuid', references: 'users' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    completed_at: { type: 'timestamptz' },
  });

  // Import Jobs
  pgm.createTable('import_jobs', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    import_type: { type: 'text', notNull: true },
    source_url: { type: 'text' },
    status: { type: 'text', default: 'pending' },
    records_processed: { type: 'int', default: 0 },
    records_failed: { type: 'int', default: 0 },
    error_log: { type: 'jsonb' },
    created_by: { type: 'uuid', references: 'users' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    completed_at: { type: 'timestamptz' },
  });

  // Data Archives
  pgm.createTable('data_archives', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    archive_type: { type: 'text', notNull: true },
    storage_path: { type: 'text', notNull: true },
    checksum: { type: 'text', notNull: true },
    record_count: { type: 'int' },
    date_range: { type: 'jsonb' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // WHITE-LABEL & BRANDING
  // ───────────────────────────────────────────────────────────────────────────

  // Custom Branding
  pgm.createTable('custom_branding', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE', unique: true },
    logo_url: { type: 'text' },
    favicon_url: { type: 'text' },
    primary_color: { type: 'text' },
    secondary_color: { type: 'text' },
    custom_css: { type: 'text' },
    custom_domain: { type: 'text' },
    updated_at: { type: 'timestamptz', default: pgm.func('now()') },
  });

  // Email Templates
  pgm.createTable('email_templates', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    template_type: { type: 'text', notNull: true },
    subject: { type: 'text', notNull: true },
    body_html: { type: 'text', notNull: true },
    body_text: { type: 'text' },
    variables: { type: 'text[]' },
    is_custom: { type: 'boolean', default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('email_templates', ['org_id', 'template_type']);

  // Custom Domains
  pgm.createTable('custom_domains', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    domain: { type: 'text', notNull: true, unique: true },
    status: { type: 'text', default: 'pending_verification' },
    verification_token: { type: 'text' },
    ssl_status: { type: 'text', default: 'pending' },
    verified_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // ADVANCED SEARCH & DISCOVERY
  // ───────────────────────────────────────────────────────────────────────────

  // Search Index
  pgm.createTable('search_index', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    resource_type: { type: 'text', notNull: true },
    resource_id: { type: 'uuid', notNull: true },
    title: { type: 'text', notNull: true },
    content: { type: 'text' },
    tags: { type: 'text[]' },
    metadata: { type: 'jsonb' },
    indexed_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('search_index', ['org_id', 'resource_type']);
  // Trigram indexes support substring and fuzzy text search on plain text columns.
  pgm.sql(
    'CREATE INDEX IF NOT EXISTS search_index_title_trgm_idx ON search_index USING GIN (title gin_trgm_ops)',
  );
  pgm.sql(
    'CREATE INDEX IF NOT EXISTS search_index_content_trgm_idx ON search_index USING GIN (content gin_trgm_ops)',
  );

  // Search History
  pgm.createTable('search_history', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    user_id: { type: 'uuid', references: 'users' },
    query: { type: 'text', notNull: true },
    filters: { type: 'jsonb' },
    results_count: { type: 'int' },
    searched_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Saved Searches
  pgm.createTable('saved_searches', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    user_id: { type: 'uuid', references: 'users' },
    name: { type: 'text', notNull: true },
    query: { type: 'text', notNull: true },
    filters: { type: 'jsonb' },
    notify_on_change: { type: 'boolean', default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // ADDITIONAL FEATURES
  // ───────────────────────────────────────────────────────────────────────────

  // Notifications Preferences
  pgm.createTable('notification_preferences', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    user_id: { type: 'uuid', references: 'users', onDelete: 'CASCADE', unique: true },
    email_enabled: { type: 'boolean', default: true },
    slack_enabled: { type: 'boolean', default: false },
    pagerduty_enabled: { type: 'boolean', default: false },
    webhook_enabled: { type: 'boolean', default: false },
    quiet_hours: { type: 'jsonb' },
    updated_at: { type: 'timestamptz', default: pgm.func('now()') },
  });

  // User Sessions
  pgm.createTable('user_sessions', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    user_id: { type: 'uuid', references: 'users', onDelete: 'CASCADE' },
    token_hash: { type: 'text', notNull: true },
    ip_address: { type: 'text' },
    user_agent: { type: 'text' },
    expires_at: { type: 'timestamptz', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('user_sessions', ['user_id']);
  pgm.createIndex('user_sessions', ['expires_at']);

  // API Usage Tiers
  pgm.createTable('usage_tiers', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    name: { type: 'text', notNull: true },
    request_limit: { type: 'bigint', notNull: true },
    service_limit: { type: 'int', notNull: true },
    price_per_month: { type: 'numeric', notNull: true },
    features: { type: 'jsonb' },
  });

  // Usage Alerts
  pgm.createTable('usage_alerts', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    threshold_percentage: { type: 'int', notNull: true },
    alert_type: { type: 'text', notNull: true },
    notified: { type: 'boolean', default: false },
    notified_at: { type: 'timestamptz' },
    billing_period: { type: 'date', notNull: true },
  });

  // Environment Variables (for services)
  pgm.createTable('service_env_vars', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    key: { type: 'text', notNull: true },
    value_encrypted: { type: 'text', notNull: true },
    is_secret: { type: 'boolean', default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('service_env_vars', ['service_id']);

  // Service Tags
  pgm.createTable('service_tags', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    tag: { type: 'text', notNull: true },
  });
  pgm.createIndex('service_tags', ['service_id']);
  pgm.createIndex('service_tags', ['tag']);

  // Endpoint Documentation
  pgm.createTable('endpoint_docs', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    endpoint_id: { type: 'uuid', references: 'endpoints', onDelete: 'CASCADE', unique: true },
    summary: { type: 'text' },
    description: { type: 'text' },
    examples: { type: 'jsonb' },
    deprecated: { type: 'boolean', default: false },
    deprecation_message: { type: 'text' },
    updated_by: { type: 'uuid', references: 'users' },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Rate Limit Overrides
  pgm.createTable('rate_limit_overrides', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    endpoint_pattern: { type: 'text', notNull: true },
    requests_per_minute: { type: 'int', notNull: true },
    burst_limit: { type: 'int' },
  });

  // IP Access Rules
  pgm.createTable('ip_access_rules', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    ip_range: { type: 'text', notNull: true },
    action: { type: 'text', notNull: true, check: "action IN ('allow', 'deny')" },
    description: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Maintenance Windows
  pgm.createTable('maintenance_windows', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', references: 'organizations', onDelete: 'CASCADE' },
    service_id: { type: 'uuid', references: 'services', onDelete: 'CASCADE' },
    start_time: { type: 'timestamptz', notNull: true },
    end_time: { type: 'timestamptz', notNull: true },
    reason: { type: 'text' },
    notified: { type: 'boolean', default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // ADD COLUMNS TO EXISTING TABLES
  // ───────────────────────────────────────────────────────────────────────────

  // Add to organizations
  pgm.addColumn('organizations', {
    industry: { type: 'text' },
    company_size: { type: 'text' },
    timezone: { type: 'text', default: 'UTC' },
    data_residency: { type: 'text', default: 'us-east-1' },
  });

  // Add to services
  pgm.addColumn('services', {
    repository_url: { type: 'text' },
    documentation_url: { type: 'text' },
    health_check_url: { type: 'text' },
    metadata: { type: 'jsonb' },
  });

  // Add to endpoints
  pgm.addColumn('endpoints', {
    avg_latency_ms: { type: 'numeric' },
    p99_latency_ms: { type: 'numeric' },
    error_rate: { type: 'numeric' },
    requests_per_day: { type: 'bigint' },
  });

  // Add to change_events
  pgm.addColumn('change_events', {
    impact_score: { type: 'int' },
    affected_consumers: { type: 'int' },
    auto_resolved: { type: 'boolean', default: false },
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  // Drop all new tables (in reverse order of creation)
  const tables = [
    'maintenance_windows',
    'ip_access_rules',
    'rate_limit_overrides',
    'endpoint_docs',
    'service_tags',
    'service_env_vars',
    'usage_alerts',
    'usage_tiers',
    'user_sessions',
    'notification_preferences',
    'saved_searches',
    'search_history',
    'search_index',
    'custom_domains',
    'email_templates',
    'custom_branding',
    'data_archives',
    'import_jobs',
    'export_jobs',
    'query_performance',
    'performance_metrics',
    'query_cache',
    'integration_sync_logs',
    'integration_mappings',
    'integration_connections',
    'data_processing_records',
    'retention_policies',
    'compliance_evidence',
    'compliance_frameworks',
    'webhook_deliveries',
    'outbound_webhooks',
    'workflow_executions',
    'workflows',
    'report_executions',
    'reports',
    'custom_dashboards',
    'analytics_events',
    'proxy_logs',
    'gateway_routes',
    'gateway_configs',
    'threat_detections',
    'secret_scans',
    'security_policies',
    'security_events',
  ];

  for (const table of tables) {
    pgm.dropTable(table, { cascade: true, ifExists: true });
  }

  // Remove added columns
  pgm.dropColumn('change_events', 'impact_score');
  pgm.dropColumn('change_events', 'affected_consumers');
  pgm.dropColumn('change_events', 'auto_resolved');
  pgm.dropColumn('endpoints', 'avg_latency_ms');
  pgm.dropColumn('endpoints', 'p99_latency_ms');
  pgm.dropColumn('endpoints', 'error_rate');
  pgm.dropColumn('endpoints', 'requests_per_day');
  pgm.dropColumn('services', 'repository_url');
  pgm.dropColumn('services', 'documentation_url');
  pgm.dropColumn('services', 'health_check_url');
  pgm.dropColumn('services', 'metadata');
  pgm.dropColumn('organizations', 'industry');
  pgm.dropColumn('organizations', 'company_size');
  pgm.dropColumn('organizations', 'timezone');
  pgm.dropColumn('organizations', 'data_residency');
}
