import { inferSchema, redactPii } from './schema.js';

export interface TrafficSnapshot {
  method: string;
  path: string;
  requestSchema: any | null;
  responseSchema: Record<string, any>;
  capturedAt: string;
  latencyMs?: number;
}

export interface FlowGuardConfig {
  apiKey: string;
  service: string;
  env?: string;
  ingestUrl?: string;
  batchSize?: number;
  flushIntervalMs?: number;
  piiFields?: string[];
  debug?: boolean;
  /**
   * List of path patterns to ignore.
   * Supports wildcards: '/health', '/metrics', '/internal/*'
   * Default: ['/health', '/healthz', '/metrics', '/ping', '/favicon.ico']
   */
  ignore?: string[];
}

export class FlowGuardClient {
  private buffer: TrafficSnapshot[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private customPiiFields: Set<string>;
  private ignorePatterns: RegExp[];

  constructor(private config: FlowGuardConfig) {
    this.config.env = this.config.env || process.env.NODE_ENV || 'production';
    this.config.ingestUrl = this.config.ingestUrl || 'https://api.flowguard.dev/v1/ingest';
    this.config.batchSize = this.config.batchSize || 100;
    this.config.flushIntervalMs = this.config.flushIntervalMs || 10000;
    this.customPiiFields = new Set((this.config.piiFields || []).map(f => f.toLowerCase()));
    
    // Pre-compile ignore patterns
    const defaultIgnore = ['/health', '/healthz', '/metrics', '/ping', '/favicon.ico'];
    const ignoreList = this.config.ignore || defaultIgnore;
    this.ignorePatterns = ignoreList.map(pattern => {
      const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regexPattern = escaped
        .replace(/\\\*\\\*/g, '.*')
        .replace(/\\\*/g, '[^/]*');
      return new RegExp(`^${regexPattern}$`);
    });

    this.startFlushTimer();
  }

  public record(data: {
    method: string;
    path: string;
    requestBody?: any;
    responseBody?: any;
    statusCode: number;
    startTime: [number, number];
  }) {
    try {
      const diff = process.hrtime(data.startTime);
      const latencyMs = Math.round(diff[0] * 1000 + diff[1] / 1000000);

      const snapshot: TrafficSnapshot = {
        method: data.method,
        path: data.path,
        requestSchema: data.requestBody ? inferSchema(redactPii(data.requestBody, undefined, this.customPiiFields)) : null,
        responseSchema: {
          [data.statusCode.toString()]: inferSchema(redactPii(data.responseBody, undefined, this.customPiiFields))
        },
        capturedAt: new Date().toISOString(),
        latencyMs
      };

      this.buffer.push(snapshot);

      if (this.buffer.length >= (this.config.batchSize || 100)) {
        this.flush();
      }
    } catch (err) {
      if (this.config.debug) console.error('[FlowGuard] Capture error:', err);
      // Fail open: never throw to the user service
    }
  }

  public async flush() {
    if (this.buffer.length === 0) return;

    const snapshots = [...this.buffer];
    this.buffer = [];

    const payload = {
      service: this.config.service,
      env: this.config.env,
      sdkVersion: '1.0.0',
      snapshots
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);
      const response = await fetch(this.config.ingestUrl!, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.config.apiKey}`
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!response.ok && this.config.debug) {
        console.error('[FlowGuard] Ingest failed:', response.status, await response.text());
      }
    } catch (err) {
      if (this.config.debug) console.error('[FlowGuard] Network error during ingest:', err);
      // Fail open: drop snapshots if unreachable
    }
  }

  private startFlushTimer() {
    this.flushTimer = setInterval(() => this.flush(), this.config.flushIntervalMs);
    this.flushTimer.unref(); // Don't keep process alive
  }

  public async shutdown() {
    if (this.flushTimer) clearInterval(this.flushTimer);
    await this.flush();
  }
}
