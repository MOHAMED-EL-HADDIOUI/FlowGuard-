// ─── JSON Schema Types ─────────────────────────────────────────────────────

export interface JsonSchemaProperty {
  type: string;
  items?: JsonSchemaProperty;
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
  enum?: unknown[];
  format?: string;
  nullable?: boolean;
  allOf?: JsonSchemaProperty[];
  anyOf?: JsonSchemaProperty[];
  oneOf?: JsonSchemaProperty[];
  $ref?: string;
  additionalProperties?: boolean | JsonSchemaProperty;
  patternProperties?: Record<string, JsonSchemaProperty>;
  deprecated?: boolean;
  description?: string;
  default?: unknown;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  discriminator?: { propertyName: string; mapping?: Record<string, string> };
}

export interface JsonSchema {
  type: string;
  required?: string[];
  properties?: Record<string, JsonSchemaProperty>;
  items?: JsonSchemaProperty;
  enum?: unknown[];
}

// ─── Endpoint Info ─────────────────────────────────────────────────────────

export interface EndpointInfo {
  method: string;
  path: string;
  service: string;
  env: string;
}

// ─── Traffic Snapshot (what SDKs send) ─────────────────────────────────────

export interface TrafficSnapshot {
  method: string;
  path: string;
  requestSchema: JsonSchema | null;
  responseSchema: Record<string, JsonSchema>;
  capturedAt: string;
  latencyMs?: number;
}

export interface IngestPayload {
  service: string;
  env: string;
  sdkVersion: string;
  snapshots: TrafficSnapshot[];
}

export interface IngestResponse {
  accepted: number;
  dropped: number;
  requestId: string;
}

// ─── Stored Schema ─────────────────────────────────────────────────────────

export interface StoredSchema {
  endpoint: EndpointInfo;
  request: JsonSchema;
  response: Record<string, JsonSchema>;
  capturedAt: string;
  sampleCount: number;
}

// ─── Change Detection ──────────────────────────────────────────────────────

export type ChangeType =
  | 'FIELD_REMOVED'
  | 'FIELD_TYPE_CHANGED'
  | 'REQUIRED_FIELD_ADDED'
  | 'OPTIONAL_TO_REQUIRED'
  | 'ENDPOINT_REMOVED'
  | 'FIELD_RENAMED'
  | 'NEW_REQUIRED_FIELD_IN_RESPONSE'
  | 'NEW_OPTIONAL_FIELD'
  | 'NEW_ENDPOINT'
  | 'ENUM_VALUE_REMOVED'
  | 'STATUS_CODE_REMOVED';

export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

export const SEVERITY_NUMERIC: Record<Severity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  INFO: 0,
};

export interface Change {
  type: ChangeType;
  severity: Severity;
  path: string;
  description: string;
  previousValue?: unknown;
  nextValue?: unknown;
  confidence?: number;
}

export interface DiffSummary {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
  total: number;
  hasBreakingChanges: boolean;
}

export interface DiffResult {
  service: string;
  env: string;
  endpoint: string;
  changedAt: string;
  previousVersion: string;
  nextVersion: string;
  changes: Change[];
  summary: DiffSummary;
}

// ─── API Error Format ──────────────────────────────────────────────────────

export interface ApiError {
  error: {
    code: string;
    message: string;
    docs?: string;
  };
}

// ─── Pagination ────────────────────────────────────────────────────────────

export interface Pagination {
  cursor: string | null;
  hasMore: boolean;
}

// ─── Organization ──────────────────────────────────────────────────────────

export type Plan = 'free' | 'pro' | 'enterprise';

export type OrgRole = 'owner' | 'admin' | 'member' | 'readonly';

export type ApiKeyScope = 'ingest' | 'read' | 'admin';

// ─── Plan Limits ───────────────────────────────────────────────────────────

export const PLAN_LIMITS: Record<Plan, { maxServices: number; maxRequestsPerMonth: number }> = {
  free: { maxServices: 2, maxRequestsPerMonth: 10_000 },
  pro: { maxServices: 20, maxRequestsPerMonth: 1_000_000 },
  enterprise: { maxServices: Number.MAX_SAFE_INTEGER, maxRequestsPerMonth: Number.MAX_SAFE_INTEGER },
};
