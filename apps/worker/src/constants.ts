/**
 * Worker-specific constants
 */

// ─── Worker Concurrency ────────────────────────────────────────────────────
export const CONTRACT_ANALYSIS_CONCURRENCY = 5;
export const CONTRACT_ANALYSIS_RATE_LIMIT_MAX = 10;
export const CONTRACT_ANALYSIS_RATE_LIMIT_DURATION_MS = 1000;

export const ALERT_FANOUT_CONCURRENCY = 10;
export const ALERT_FANOUT_RATE_LIMIT_MAX = 100;
export const ALERT_FANOUT_RATE_LIMIT_DURATION_MS = 60000; // 1 minute

// ─── Retry Configuration ───────────────────────────────────────────────────
export const ALERT_DELIVERY_MAX_ATTEMPTS = 3;
export const ALERT_DELIVERY_BACKOFF_DELAY_MS = 1000;
export const ALERT_DELIVERY_REMOVE_ON_COMPLETE_COUNT = 1000;
export const ALERT_DELIVERY_REMOVE_ON_FAIL_COUNT = 5000;

// ─── Cache TTLs ────────────────────────────────────────────────────────────
export const ENDPOINT_CACHE_TTL_SECONDS = 300; // 5 minutes

// ─── Diff Engine ───────────────────────────────────────────────────────────
export const DEFAULT_DIFF_MAX_DEPTH = 20;
