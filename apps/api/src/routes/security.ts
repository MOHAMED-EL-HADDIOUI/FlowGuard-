import type { FastifyInstance } from 'fastify';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';
import crypto from 'node:crypto';

/**
 * Advanced Security Features
 * - Secret scanning
 * - Threat detection
 * - Access patterns
 * - Security audit
 */
export async function securityRoutes(fastify: FastifyInstance) {

  // ── Scan for Exposed Secrets ───────────────────────────────────────────────
  fastify.get('/services/:serviceId/security/secrets-scan', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // 🔒 IDOR PROTECTION: Validate ownership
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    // Get all captured schemas
    const schemasResult = await pool.query(
      `SELECT sv.request_schema, sv.response_schema, ep.path_pattern
       FROM schema_versions sv
       JOIN endpoints ep ON sv.endpoint_id = ep.id
       JOIN environments ev ON ep.env_id = ev.id
       WHERE ev.service_id = $1`,
      [serviceId]
    );

    const secrets = scanForSecrets(schemasResult.rows);

    reply.send({
      serviceId,
      scannedEndpoints: schemasResult.rows.length,
      secretsFound: secrets.length,
      secrets,
      riskLevel: calculateSecretRiskLevel(secrets),
    });
  });

  // ── Detect API Threats ─────────────────────────────────────────────────────
  fastify.get('/services/:serviceId/security/threats', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { timeframe = '24h' } = request.query as { timeframe?: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // 🔒 IDOR PROTECTION: Validate ownership
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const threats = await detectThreats(serviceId, timeframe);

    reply.send({
      serviceId,
      timeframe,
      threats,
      threatCount: threats.length,
      riskScore: calculateThreatRiskScore(threats),
    });
  });

  // ── Get Access Patterns ────────────────────────────────────────────────────
  fastify.get('/services/:serviceId/security/access-patterns', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // 🔒 IDOR PROTECTION: Validate ownership
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const patterns = await getAccessPatterns(serviceId);

    reply.send({
      serviceId,
      patterns,
      anomalies: patterns.filter((p: any) => p.isAnomalous),
    });
  });

  // ── Security Audit Report ──────────────────────────────────────────────────
  fastify.get('/organizations/:orgId/security/audit', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };
    const { period = '30d' } = request.query as { period?: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // 🔒 IDOR PROTECTION: Validate ownership
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    // Validate period format to prevent SQL injection
    const periodMatch = period.match(/^(\d+)([dwmy])$/);
    if (!periodMatch) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid period format. Use e.g., 30d, 7w, 3m' } });
    }

    const audit = await generateSecurityAudit(orgId, period);

    reply.send(audit);
  });

  // ── Rotate API Keys ────────────────────────────────────────────────────────
  fastify.post('/api-keys/:keyId/rotate', async (request, reply) => {
    const { keyId } = request.params as { keyId: string };
    const { reason } = request.body as { reason?: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // Get existing key info
    const keyResult = await pool.query(
      `SELECT * FROM api_keys WHERE id = $1`,
      [keyId]
    );

    if (keyResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'API key not found' }});
    }

    const existingKey = keyResult.rows[0];

    // Revoke old key
    await pool.query(
 `UPDATE api_keys SET revoked_at = now() WHERE id = $1`,
      [keyId]
    );

    // Generate new key
    const newKey = generateApiKey();
    const newKeyHash = await hashApiKey(newKey);
    const newPrefix = newKey.slice(0, 12);

    // Create new key
    const newKeyResult = await pool.query(
      `INSERT INTO api_keys (org_id, name, key_hash, prefix, scope, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [existingKey.org_id, `${existingKey.name} (Rotated)`, newKeyHash, newPrefix, existingKey.scope, auth.apiKeyId]
    );

    // Log rotation
    await pool.query(
      `INSERT INTO security_events (org_id, event_type, details)
       VALUES ($1, 'api_key_rotated', $2)`,
      [existingKey.org_id, JSON.stringify({ oldKeyId: keyId, newKeyId: newKeyResult.rows[0].id, reason })]
    );

    reply.send({
      success: true,
      key: newKey, // Only shown once
      prefix: newPrefix,
      warning: 'Store this key securely. It will not be shown again.',
    });
  });

  // ── Get Security Events ────────────────────────────────────────────────────
  fastify.get('/organizations/:orgId/security/events', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };
    const { type, limit = 100 } = request.query as { type?: string; limit?: number };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // 🔒 IDOR PROTECTION: Validate ownership
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    let query = `SELECT * FROM security_events WHERE org_id = $1`;
    const params: any[] = [orgId];

    if (type) {
      query += ` AND event_type = $2`;
      params.push(type);
    }

    query += ` ORDER BY created_at DESC LIMIT $${params.length + 1}`;
    params.push(limit);

    const result = await pool.query(query, params);

    reply.send({
      events: result.rows,
      total: result.rows.length,
    });
  });

  // ── Configure Security Policies ────────────────────────────────────────────
  fastify.post('/organizations/:orgId/security/policies', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };
    const policies = request.body as {
      passwordPolicy?: any;
      mfaPolicy?: any;
      ipWhitelist?: string[];
      sessionTimeout?: number;
      apiKeyRotationDays?: number;
    };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // 🔒 IDOR PROTECTION: Validate ownership
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    const result = await pool.query(
      `INSERT INTO security_policies (org_id, policies)
       VALUES ($1, $2)
       ON CONFLICT (org_id) DO UPDATE SET policies = EXCLUDED.policies, updated_at = now()
       RETURNING *`,
      [orgId, JSON.stringify(policies)]
    );

    reply.send(result.rows[0]);
  });

  // ── Get Security Policies ──────────────────────────────────────────────────
  fastify.get('/organizations/:orgId/security/policies', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // 🔒 IDOR PROTECTION: Validate ownership
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    const result = await pool.query(
      `SELECT * FROM security_policies WHERE org_id = $1`,
      [orgId]
    );

    reply.send(result.rows[0] || { orgId, policies: {} });
  });
}

/**
 * Calculate Shannon entropy of a string to detect high-entropy keys
 */
function calculateEntropy(str: string): number {
  const len = str.length;
  if (len === 0) return 0;
  const frequencies: Record<string, number> = {};
  for (const char of str) {
    frequencies[char] = (frequencies[char] || 0) + 1;
  }
  return Object.values(frequencies).reduce((sum, f) => {
    const p = f / len;
    return sum - p * Math.log2(p);
  }, 0);
}

/**
 * Scan schemas for exposed secrets using patterns and entropy analysis
 */
function scanForSecrets(schemas: any[]) {
  const secrets: any[] = [];
  
  // High-signal patterns
  const patterns = {
    awsKey: /\bAKIA[0-9A-Z]{16}\b/g,
    awsSecret: /\b[A-Za-z0-9/+=]{40}\b/g,
    githubToken: /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/g,
    stripeKey: /\b[sk|pk]_(?:live|test)_[0-9a-zA-Z]{24,}\b/g,
    googleApiKey: /\bAIza[0-9A-Za-z\\-_]{35}\b/g,
    jwt: /\beyJ[A-Za-z0-9-_]+\.eyJ[A-Za-z0-9-_]+\.[A-Za-z0-9-_.+/=]*\b/g,
    slackWebhook: /\bhttps:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+\b/g,
  };

  for (const schema of schemas) {
    const requestStr = JSON.stringify(schema.request_schema || '');
    const responseStr = JSON.stringify(schema.response_schema || '');
    const combined = requestStr + ' ' + responseStr;

    // 1. Pattern-based detection
    for (const [type, pattern] of Object.entries(patterns)) {
      const matches = combined.match(pattern) || [];
      for (const match of matches) {
        secrets.push({
          type,
          location: 'schema_body',
          endpoint: schema.path_pattern,
          severity: getSecretSeverity(type),
          sample: maskSecret(match),
        });
      }
    }

    // 2. Entropy-based detection (looking for generic 32+ char high-entropy strings)
    const words = combined.split(/["'\s,:]+/);
    for (const word of words) {
      if (word.length >= 32 && word.length <= 128) {
        const entropy = calculateEntropy(word);
        if (entropy > 4.5) { // High entropy threshold
          // Check if already caught by patterns
          if (!secrets.some(s => word.includes(s.sample.replace(/\*/g, '')))) {
            secrets.push({
              type: 'high_entropy_string',
              location: 'schema_body',
              endpoint: schema.path_pattern,
              severity: 'medium',
              sample: maskSecret(word),
              entropy: Math.round(entropy * 100) / 100,
            });
          }
        }
      }
    }
  }

  // Deduplicate by sample
  return Array.from(new Map(secrets.map(s => [s.sample, s])).values());
}

function getSecretSeverity(type: string): 'critical' | 'high' | 'medium' | 'low' {
  const severities: Record<string, 'critical' | 'high' | 'medium' | 'low'> = {
    awsKey: 'critical',
    awsSecret: 'critical',
    stripeKey: 'critical',
    githubToken: 'high',
    jwt: 'high',
    genericSecret: 'medium',
  };
  return severities[type] ?? 'low';
}

function maskSecret(secret: string): string {
  if (secret.length <= 8) return '***';
  return secret.slice(0, 4) + '***' + secret.slice(-4);
}

function calculateSecretRiskLevel(secrets: any[]): 'critical' | 'high' | 'medium' | 'low' {
  if (secrets.some(s => s.severity === 'critical')) return 'critical';
  if (secrets.some(s => s.severity === 'high')) return 'high';
  if (secrets.length > 5) return 'medium';
  return 'low';
}

/**
 * Detect API threats
 */
async function detectThreats(serviceId: string, timeframe: string): Promise<any[]> {
  const threats: any[] = [];

  // Detect unusual access patterns
  const accessResult = await pool.query(
    `SELECT 
       DATE_TRUNC('hour', captured_at) as hour,
       COUNT(*) as requests
     FROM schema_versions sv
     JOIN endpoints ep ON sv.endpoint_id = ep.id
     JOIN environments ev ON ep.env_id = ev.id
     WHERE ev.service_id = $1
     AND captured_at > now() - INTERVAL '7 days'
     GROUP BY DATE_TRUNC('hour', captured_at)
     ORDER BY hour DESC`,
    [serviceId]
  );

  // Detect spikes
  const avg = accessResult.rows.reduce((sum: number, r: any) => sum + parseInt(r.requests), 0) / accessResult.rows.length;
  
  for (const row of accessResult.rows) {
    const requests = parseInt(row.requests);
    if (requests > avg * 5) {
      threats.push({
        type: 'traffic_spike',
        severity: 'medium',
        timestamp: row.hour,
        details: `Traffic spike detected: ${requests} requests (avg: ${Math.round(avg)})`,
        recommendation: 'Investigate source of unusual traffic',
      });
    }
  }

  // Detect potential injection attempts
  const injectionResult = await pool.query(
    `SELECT path_pattern, COUNT(*) as count
     FROM endpoints ep
     JOIN environments ev ON ep.env_id = ev.id
     WHERE ev.service_id = $1
     AND (path_pattern ILIKE '%SELECT%' 
          OR path_pattern ILIKE '%UNION%' 
          OR path_pattern ILIKE '%DROP%'
          OR path_pattern ILIKE '%<script>%')
     GROUP BY path_pattern`,
    [serviceId]
  );

  for (const row of injectionResult.rows) {
    threats.push({
      type: 'potential_injection',
      severity: 'high',
      endpoint: row.path_pattern,
      count: row.count,
      recommendation: 'Review and sanitize input validation',
    });
  }

  return threats;
}

function calculateThreatRiskScore(threats: any[]): number {
  const severityScores: Record<string, number> = { critical: 10, high: 7, medium: 4, low: 1 };
  const totalScore = threats.reduce((sum, t) => sum + (severityScores[t.severity] || 0), 0);
  return Math.min(100, totalScore * 2);
}

/**
 * Get access patterns
 */
async function getAccessPatterns(serviceId: string): Promise<any[]> {
  const patternsResult = await pool.query(
    `SELECT 
       ep.path_pattern,
       ep.method,
       COUNT(DISTINCT DATE_TRUNC('day', sv.captured_at)) as days_active,
       COUNT(*) as total_requests,
       AVG(sv.sample_count) as avg_samples
     FROM endpoints ep
     JOIN environments ev ON ep.env_id = ev.id
     JOIN schema_versions sv ON ep.id = sv.endpoint_id
     WHERE ev.service_id = $1
     GROUP BY ep.path_pattern, ep.method
     ORDER BY total_requests DESC
     LIMIT 50`,
    [serviceId]
  );

  return patternsResult.rows.map((r: any) => ({
    ...r,
    isAnomalous: parseInt(r.total_requests) < 5 && parseInt(r.days_active) > 7,
  }));
}

/**
 * Generate security audit report
 */
async function generateSecurityAudit(orgId: string, period: string) {
  // Parse period safely — only allow numeric + unit format
  const periodMatch = period.match(/^(\d+)([dwmy])$/);
  const periodDays = periodMatch
    ? ({ d: 1, w: 7, m: 30, y: 365 }[periodMatch[2]]! * parseInt(periodMatch[1]))
    : 30;

  const [keyStats, eventStats, policyResult] = await Promise.all([
    pool.query(
      `SELECT 
         COUNT(*) as total_keys,
         COUNT(*) FILTER (WHERE revoked_at IS NOT NULL) as revoked_keys,
         COUNT(*) FILTER (WHERE last_used_at < now() - INTERVAL '90 days') as stale_keys,
         MAX(created_at) as newest_key
       FROM api_keys
       WHERE org_id = $1`,
      [orgId]
    ),
    pool.query(
      `SELECT 
         event_type,
         COUNT(*) as count
       FROM security_events
       WHERE org_id = $1
       AND created_at > now() - ($2 * INTERVAL '1 day')
       GROUP BY event_type`,
      [orgId, periodDays]
    ),
    pool.query(
      `SELECT policies FROM security_policies WHERE org_id = $1`,
      [orgId]
    ),
  ]);

  const stats = keyStats.rows[0] || {};
  
  return {
    orgId,
    period,
    summary: {
      totalApiKeys: stats.total_keys || 0,
      revokedKeys: stats.revoked_keys || 0,
      staleKeys: stats.stale_keys || 0,
      securityEvents: eventStats.rows.reduce((sum: number, r: any) => sum + r.count, 0),
    },
    keyMetrics: stats,
    eventsByType: eventStats.rows,
    policies: policyResult.rows[0]?.policies || {},
    recommendations: generateSecurityRecommendations(stats, eventStats.rows),
  };
}

function generateSecurityRecommendations(keyStats: any, events: any[]): string[] {
  const recommendations: string[] = [];

  if (parseInt(keyStats.stale_keys || 0) > 0) {
    recommendations.push(`Review and revoke ${keyStats.stale_keys} stale API keys`);
  }

  const authFailures = events.find((e: any) => e.event_type === 'auth_failure');
  if (authFailures && parseInt(authFailures.count) > 10) {
    recommendations.push('Investigate high number of authentication failures');
  }

  if (parseInt(keyStats.total_keys || 0) > 50) {
    recommendations.push('Consider implementing API key rotation policy');
  }

  if (recommendations.length === 0) {
    recommendations.push('Security posture looks good. Continue monitoring.');
  }

  return recommendations;
}

/**
 * Generate secure API key
 */
function generateApiKey(): string {
  const env = process.env.NODE_ENV || 'development';
  const prefix = env === 'production' ? 'fg_live' : 'fg_test';
  const random = crypto.randomBytes(16).toString('hex');
  return `${prefix}_${random}`;
}

/**
 * Hash API key for storage
 */
async function hashApiKey(key: string): Promise<string> {
  const bcrypt = await import('bcrypt');
  return bcrypt.hash(key, 12);
}
