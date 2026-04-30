/**
 * Application-wide constants
 * Centralized configuration values for easier tuning and maintenance
 */

// ─── Request Limits ────────────────────────────────────────────────────────
export const REQUEST_BODY_LIMIT_BYTES = 10 * 1024 * 1024; // 10MB
export const MAX_SNAPSHOTS_PER_BATCH = 500;

// ─── Cache TTLs (seconds) ──────────────────────────────────────────────────
export const API_KEY_CACHE_TTL_SECONDS = 5;
export const DEDUPLICATION_WINDOW_SECONDS = 300; // 5 minutes
export const DASHBOARD_STATS_CACHE_TTL_SECONDS = 60;

// ─── Rate Limits ───────────────────────────────────────────────────────────
export const INGEST_RATE_LIMIT_PER_ORG = 1000; // requests per minute
export const INGEST_RATE_LIMIT_WINDOW_SECONDS = 60;
export const AUTH_RATE_LIMIT_PER_IP = 10; // attempts per minute
export const AUTH_RATE_LIMIT_WINDOW_SECONDS = 60;

// ─── Database Connection Pool ──────────────────────────────────────────────
export const DB_POOL_MAX_CONNECTIONS = 20;
export const DB_POOL_MIN_CONNECTIONS = 2;
export const DB_POOL_IDLE_TIMEOUT_MS = 30000;
export const DB_POOL_CONNECTION_TIMEOUT_MS = 2000;

// ─── Worker Concurrency ────────────────────────────────────────────────────
export const CONTRACT_ANALYSIS_CONCURRENCY = 5;
export const CONTRACT_ANALYSIS_RATE_LIMIT_MAX = 10;
export const CONTRACT_ANALYSIS_RATE_LIMIT_DURATION_MS = 1000;

export const ALERT_FANOUT_CONCURRENCY = 10;
export const ALERT_FANOUT_RATE_LIMIT_MAX = 100;
export const ALERT_FANOUT_RATE_LIMIT_DURATION_MS = 60000; // 1 minute

// ─── Diff Engine ───────────────────────────────────────────────────────────
export const DEFAULT_DIFF_MAX_DEPTH = 20;
export const MAX_STRING_LENGTH_FOR_LEVENSHTEIN = 200;

// ─── Retry Configuration ───────────────────────────────────────────────────
export const ALERT_DELIVERY_MAX_ATTEMPTS = 3;
export const ALERT_DELIVERY_BACKOFF_DELAY_MS = 1000;
export const ALERT_DELIVERY_REMOVE_ON_COMPLETE_COUNT = 1000;
export const ALERT_DELIVERY_REMOVE_ON_FAIL_COUNT = 5000;

// ─── Security ──────────────────────────────────────────────────────────────
export const MIN_WEBHOOK_SECRET_LENGTH = 32;
export const API_KEY_PREFIX_LENGTH = 12;
export const BCRYPT_ROUNDS = 10;

// ─── Timeouts ──────────────────────────────────────────────────────────────
export const WEBHOOK_TIMEOUT_MS = 5000;
export const EXTERNAL_API_TIMEOUT_MS = 10000;

// ─── Data Retention ────────────────────────────────────────────────────────
export const CHANGE_EVENTS_RETENTION_DAYS = 90;
export const ALERT_DELIVERIES_RETENTION_DAYS = 30;
export const AUDIT_LOGS_RETENTION_DAYS = 365;
