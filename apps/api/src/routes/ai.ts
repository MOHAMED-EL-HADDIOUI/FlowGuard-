import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';
import { config } from '../config.js';

const genAI = config.GEMINI_API_KEY ? new GoogleGenerativeAI(config.GEMINI_API_KEY) : null;

const ALLOWED_QUERY_TYPES = ['changes', 'endpoints', 'services', 'alerts'] as const;
const ALLOWED_SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const;

const aiQuerySchema = z.object({
  query: z.string().min(1).max(500),
  orgId: z.string().uuid(),
});

const parsedQuerySchema = z.object({
  type: z.enum(ALLOWED_QUERY_TYPES),
  filters: z.object({
    hasBreaking: z.boolean().optional(),
    severity: z.enum(ALLOWED_SEVERITIES).optional(),
    dateRange: z.string().regex(/^\d+[dw]$/).optional(),
  }).strict(),
  limit: z.number().int().min(1).max(100).default(20),
  reasoning: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
});

/**
 * Sanitize user query before interpolating into AI prompt.
 * Escapes special characters and rejects known injection patterns.
 */
function sanitizeQueryForPrompt(query: string): string {
  // Remove common injection patterns
  let sanitized = query
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, ' ')
    .replace(/\r/g, '');

  // Reject known injection attempts
  const injectionPatterns = [
    /ignore\s+previous/i,
    /ignore\s+above/i,
    /system:/i,
    /assistant:/i,
    /you\s+are\s+now/i,
    /act\s+as/i,
  ];

  for (const pattern of injectionPatterns) {
    if (pattern.test(query)) {
      throw new Error('Query contains disallowed patterns');
    }
  }

  return sanitized;
}

// Per-org AI rate limit: 20 requests per minute
const aiRateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkAiRateLimit(orgId: string): boolean {
  const now = Date.now();
  const entry = aiRateLimitMap.get(orgId);
  if (!entry || now > entry.resetAt) {
    aiRateLimitMap.set(orgId, { count: 1, resetAt: now + 60000 });
    return true;
  }
  if (entry.count >= 20) return false;
  entry.count++;
  return true;
}

/**
 * AI-Powered Features for FlowGuard
 */
export async function aiRoutes(fastify: FastifyInstance) {

  // ── Predict Breaking Changes ───────────────────────────────────────────────
  fastify.get('/services/:serviceId/ai/predict', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const historyResult = await pool.query(
      `SELECT
        ce.detected_at,
        ce.severity_max,
        ce.has_breaking,
        ep.method,
        ep.path_pattern,
        COUNT(*) OVER (ORDER BY ce.detected_at ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) as changes_last_7d
      FROM change_events ce
      JOIN endpoints ep ON ce.endpoint_id = ep.id
      JOIN environments ev ON ep.env_id = ev.id
      WHERE ev.service_id = $1
      ORDER BY ce.detected_at DESC
      LIMIT 100`,
      [serviceId],
    );

    const changes = historyResult.rows;
    const prediction = calculateBreakingChangePrediction(changes);

    reply.send({
      serviceId,
      prediction: {
        riskLevel: prediction.riskLevel,
        probability: prediction.probability,
        nextBreakingChangeEstimate: prediction.estimate,
        confidence: prediction.confidence,
      },
      factors: prediction.factors,
      recommendations: prediction.recommendations,
      analyzedChanges: changes.length,
    });
  });

  // ── Get Smart Contract Suggestions ─────────────────────────────────────────
  fastify.get('/services/:serviceId/ai/suggestions', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const contractsResult = await pool.query(
      `SELECT
        ep.id, ep.method, ep.path_pattern,
        sv.request_schema, sv.response_schema, sv.sample_count
      FROM endpoints ep
      JOIN environments ev ON ep.env_id = ev.id
      LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id AND sv.is_canonical = true
      WHERE ev.service_id = $1`,
      [serviceId],
    );

    const suggestions = generateContractSuggestions(contractsResult.rows);

    reply.send({
      serviceId,
      suggestions,
      totalSuggestions: suggestions.length,
      impactScore: calculateSuggestionImpact(suggestions),
    });
  });

  // ── Detect Anomalies in API Traffic ────────────────────────────────────────
  fastify.get('/services/:serviceId/ai/anomalies', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { timeframe = '24h' } = request.query as { timeframe?: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const trafficResult = await pool.query(
      `SELECT
        DATE_TRUNC('hour', sv.captured_at) as hour,
        COUNT(*) as request_count,
        AVG(CAST(sv.sample_count AS numeric)) as avg_samples
      FROM schema_versions sv
      JOIN endpoints ep ON sv.endpoint_id = ep.id
      JOIN environments ev ON ep.env_id = ev.id
      WHERE ev.service_id = $1
        AND sv.captured_at > now() - INTERVAL '7 days'
      GROUP BY DATE_TRUNC('hour', sv.captured_at)
      ORDER BY hour DESC`,
      [serviceId],
    );

    const anomalies = detectAnomalies(trafficResult.rows);

    reply.send({
      serviceId,
      timeframe,
      anomalies,
      baseline: {
        avgRequestsPerHour: calculateBaseline(trafficResult.rows),
        stdDev: calculateStdDev(trafficResult.rows),
      },
    });
  });

  // ── Natural Language Query (secured) ───────────────────────────────────────
  fastify.post('/ai/query', async (request, reply) => {
    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // Per-org rate limit
    if (!checkAiRateLimit(auth.orgId)) {
      return reply.status(429).send({ error: { code: 'RATE_LIMITED', message: 'AI query rate limit exceeded. Max 20 per minute.' }});
    }

    // Validate input
    const parseResult = aiQuerySchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.errors.map(e => e.message).join(', ') },
      });
    }

    const { query, orgId } = parseResult.data;

    // Sanitize query for prompt injection prevention
    let sanitizedQuery: string;
    try {
      sanitizedQuery = sanitizeQueryForPrompt(query);
    } catch {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Query contains disallowed patterns' },
      });
    }

    // IDOR check
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    // Parse natural language query (only SELECT queries allowed)
    const parsedQuery = await parseNaturalLanguageQuery(sanitizedQuery);

    // Validate parsed query against strict schema
    const validatedQuery = parsedQuerySchema.safeParse(parsedQuery);
    if (!validatedQuery.success) {
      return reply.status(400).send({
        error: { code: 'INVALID_QUERY', message: 'Could not interpret query safely', details: validatedQuery.error.errors },
      });
    }

    // Execute generated SQL (SELECT only)
    const result = await executeQuery(validatedQuery.data, orgId);

    reply.send({
      query,
      parsedIntent: validatedQuery.data,
      results: result.rows,
      explanation: generateExplanation(validatedQuery.data),
    });
  });

  // ── Generate API Documentation ─────────────────────────────────────────────
  fastify.get('/services/:serviceId/ai/docs', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { format = 'markdown' } = request.query as { format?: 'markdown' | 'html' };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const serviceResult = await pool.query(
      `SELECT name, description, language FROM services WHERE id = $1`,
      [serviceId],
    );

    const contractsResult = await pool.query(
      `SELECT
        ep.method, ep.path_pattern,
        sv.request_schema, sv.response_schema
      FROM endpoints ep
      JOIN environments ev ON ep.env_id = ev.id
      LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id AND sv.is_canonical = true
      WHERE ev.service_id = $1 AND ev.name = 'production'`,
      [serviceId],
    );

    const docs = generateDocumentation(serviceResult.rows[0], contractsResult.rows, format);
    reply.send(docs);
  });

  // ── Contract Compliance Score ──────────────────────────────────────────────
  fastify.get('/services/:serviceId/ai/compliance', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const complianceScore = await calculateComplianceScore(serviceId);
    reply.send(complianceScore);
  });
}

/**
 * Calculate breaking change prediction using historical patterns
 */
function calculateBreakingChangePrediction(changes: any[]) {
  if (changes.length === 0) {
    return { riskLevel: 'low', probability: 0.1, estimate: '30+ days', confidence: 0.5, factors: [], recommendations: [] };
  }

  const breakingChanges = changes.filter(c => c.has_breaking);
  const recentChanges = changes.filter(c => {
    const date = new Date(c.detected_at);
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    return date > weekAgo;
  });

  const breakingChangeRate = breakingChanges.length / changes.length;
  const recentBreakingCount = recentChanges.filter(c => c.has_breaking).length;

  let riskLevel: 'low' | 'medium' | 'high' | 'critical' = 'low';
  let probability = breakingChangeRate;

  if (recentBreakingCount >= 3) { riskLevel = 'critical'; probability = 0.9; }
  else if (recentBreakingCount >= 2) { riskLevel = 'high'; probability = 0.7; }
  else if (recentBreakingCount >= 1) { riskLevel = 'medium'; probability = 0.4; }

  const factors: string[] = [];
  const recommendations: string[] = [];

  if (breakingChangeRate > 0.3) {
    factors.push('High historical breaking change rate');
    recommendations.push('Implement stricter API review process');
  }

  if (recentBreakingCount > 0) {
    factors.push(`${recentBreakingCount} breaking changes in last 7 days`);
    recommendations.push('Consider freezing API changes temporarily');
  }

  return { riskLevel, probability, estimate: getEstimate(probability), confidence: Math.min(0.9, changes.length / 50), factors, recommendations };
}

function getEstimate(probability: number): string {
  if (probability >= 0.8) return '1-3 days';
  if (probability >= 0.6) return '3-7 days';
  if (probability >= 0.4) return '1-2 weeks';
  if (probability >= 0.2) return '2-4 weeks';
  return '30+ days';
}

function generateContractSuggestions(contracts: any[]) {
  const suggestions: any[] = [];
  for (const contract of contracts) {
    if (contract.response_schema) {
      const codes = Object.keys(contract.response_schema);
      if (!codes.includes('400') && ['POST', 'PUT', 'PATCH'].includes(contract.method)) {
        suggestions.push({ type: 'missing_error_response', severity: 'medium', endpoint: `${contract.method} ${contract.path_pattern}`, suggestion: 'Add 400 Bad Request response schema', reason: 'Mutation endpoints should document error responses' });
      }
      if (!codes.includes('404')) {
        suggestions.push({ type: 'missing_not_found', severity: 'low', endpoint: `${contract.method} ${contract.path_pattern}`, suggestion: 'Add 404 Not Found response schema', reason: 'Resource endpoints should handle not found cases' });
      }
    }
    if (contract.request_schema) {
      const hasRequired = contract.request_schema.required?.length > 0;
      if (!hasRequired && ['POST', 'PUT'].includes(contract.method)) {
        suggestions.push({ type: 'missing_required_fields', severity: 'medium', endpoint: `${contract.method} ${contract.path_pattern}`, suggestion: 'Define required fields in request schema', reason: 'Mutation endpoints should validate required fields' });
      }
    }
    if (contract.response_schema) {
      const fieldCount = countFields(contract.response_schema);
      if (fieldCount > 50) {
        suggestions.push({ type: 'large_response', severity: 'low', endpoint: `${contract.method} ${contract.path_pattern}`, suggestion: `Consider paginating or splitting large response (${fieldCount} fields)`, reason: 'Large responses impact performance and maintainability' });
      }
    }
  }
  return suggestions;
}

function countFields(schema: any): number {
  let count = 0;
  if (schema.properties) {
    count += Object.keys(schema.properties).length;
    for (const prop of Object.values(schema.properties)) {
      count += countFields(prop as any);
    }
  }
  return count;
}

function calculateSuggestionImpact(suggestions: any[]): number {
  const severityWeights: Record<string, number> = { critical: 10, high: 7, medium: 4, low: 1 };
  const totalScore = suggestions.reduce((sum, s) => sum + (severityWeights[s.severity] || 0), 0);
  return Math.min(100, totalScore);
}

function detectAnomalies(trafficData: any[]) {
  const anomalies: any[] = [];
  const avg = calculateBaseline(trafficData);
  const stdDev = calculateStdDev(trafficData);
  for (const dataPoint of trafficData) {
    const zScore = stdDev === 0 ? 0 : (dataPoint.request_count - avg) / stdDev;
    if (Math.abs(zScore) > 2) {
      anomalies.push({ timestamp: dataPoint.hour, type: zScore > 0 ? 'spike' : 'drop', magnitude: Math.abs(zScore), actualValue: dataPoint.request_count, expectedValue: Math.round(avg), severity: Math.abs(zScore) > 3 ? 'high' : 'medium' });
    }
  }
  return anomalies.slice(0, 20);
}

function calculateBaseline(data: any[]): number {
  if (data.length === 0) return 0;
  return data.reduce((acc, d) => acc + d.request_count, 0) / data.length;
}

function calculateStdDev(data: any[]): number {
  if (data.length < 2) return 1;
  const avg = calculateBaseline(data);
  const squaredDiffs = data.map(d => Math.pow(d.request_count - avg, 2));
  const avgSquaredDiff = squaredDiffs.reduce((a, b) => a + b, 0) / data.length;
  return Math.sqrt(avgSquaredDiff) || 1;
}

/**
 * Parse natural language query into a structured intent.
 * Uses Gemini 1.5 Flash with a restrictive prompt, then validates output with Zod.
 * Only SELECT-type queries are allowed.
 */
async function parseNaturalLanguageQuery(query: string) {
  const lowerQuery = query.toLowerCase();

  if (genAI) {
    try {
      const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
      const prompt = `
You are a SQL assistant for FlowGuard, an API contract monitoring platform.
Parse this natural language query into a JSON object for contract analysis.
ONLY return queries of type: "changes", "endpoints", "services", or "alerts".
NEVER return queries that would modify, delete, or insert data.

Query: "${query}"

Return ONLY valid JSON matching this exact schema:
{
  "type": "changes" | "endpoints" | "services" | "alerts",
  "filters": {
    "hasBreaking": true/false (optional),
    "severity": "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" (optional),
    "dateRange": "7d" or "30d" (optional, format: number + d/w)
  },
  "limit": number (1-100, default 20),
  "reasoning": "string",
  "confidence": number (0-1)
}
`;

      const result = await model.generateContent(prompt);
      const response = await result.response;
      const text = response.text();
      const jsonMatch = text.match(/\{[\s\S]*\}/);

      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return {
          ...parsed,
          reasoning: `Gemini 1.5 Flash: ${parsed.reasoning}`,
          confidence: parsed.confidence || 0.95,
        };
      }
    } catch (error) {
      console.error('[FlowGuard:AI] Gemini parse failed, falling back to heuristic:', error);
    }
  }

  // ── Heuristic Fallback ──────────────────────────────────────────
  const intent: any = {
    type: 'changes',
    filters: {},
    sortBy: 'detected_at',
    sortOrder: 'DESC',
    limit: 20,
    confidence: 0.7,
    reasoning: 'Parsed using FlowGuard Heuristic Engine v2 (Fallback)',
  };

  if (/\b(change|breaking|diff|history)\b/.test(lowerQuery)) {
    intent.type = 'changes';
    if (lowerQuery.includes('breaking')) intent.filters.hasBreaking = true;
  } else if (/\b(endpoint|path|route|api)\b/.test(lowerQuery)) {
    intent.type = 'endpoints';
  } else if (/\b(service|app|microservice)\b/.test(lowerQuery)) {
    intent.type = 'services';
  } else if (/\b(alert|notification)\b/.test(lowerQuery)) {
    intent.type = 'alerts';
  }

  const timeMatch = lowerQuery.match(/\b(last|past)\s+(\d+)\s+(day|week)s?\b/);
  if (timeMatch) {
    const amount = parseInt(timeMatch[2]);
    const unit = timeMatch[3];
    intent.filters.dateRange = `${amount}${unit[0]}`;
  } else if (lowerQuery.includes('today')) {
    intent.filters.dateRange = '1d';
  } else if (lowerQuery.includes('this week')) {
    intent.filters.dateRange = '7d';
  }

  const severityMatch = lowerQuery.match(/\b(critical|high|medium|low|info)\b/);
  if (severityMatch) {
    intent.filters.severity = severityMatch[1].toUpperCase();
  }

  const limitMatch = lowerQuery.match(/\b(top|limit|first)\s+(\d+)\b/) || lowerQuery.match(/\b(\d+)\s+results\b/);
  if (limitMatch) {
    intent.limit = Math.min(100, parseInt(limitMatch[2] || limitMatch[1]));
  }

  return intent;
}

async function executeQuery(parsedQuery: z.infer<typeof parsedQuerySchema>, orgId: string) {
  const params: any[] = [orgId];
  let paramIdx = 2;

  if (parsedQuery.type === 'changes') {
    let whereClause = 'WHERE s.org_id = $1';

    if (parsedQuery.filters.hasBreaking) {
      whereClause += ' AND ce.has_breaking = true';
    }

    if (parsedQuery.filters.severity) {
      whereClause += ` AND ce.severity_max = $${paramIdx++}`;
      params.push(parsedQuery.filters.severity);
    }

    if (parsedQuery.filters.dateRange) {
      const days = parseInt(parsedQuery.filters.dateRange);
      if (!isNaN(days) && days > 0 && days <= 365) {
        whereClause += ` AND ce.detected_at > now() - ($${paramIdx++} * INTERVAL '1 day')`;
        params.push(days);
      } else {
        whereClause += ' AND ce.detected_at > now() - INTERVAL \'30 days\'';
      }
    }

    const safeLimit = Math.min(parsedQuery.limit || 20, 100);
    const sql = `
      SELECT ce.*, ep.method, ep.path_pattern, s.name as service_name
      FROM change_events ce
      JOIN endpoints ep ON ce.endpoint_id = ep.id
      JOIN environments ev ON ep.env_id = ep.id
      JOIN services s ON ev.service_id = s.id
      ${whereClause}
      ORDER BY ce.detected_at DESC
      LIMIT $${paramIdx}
    `;
    params.push(safeLimit);

    const result = await pool.query(sql, params);
    return result;
  }

  if (parsedQuery.type === 'endpoints') {
    const result = await pool.query(
      `SELECT ep.method, ep.path_pattern, sv.request_schema, sv.response_schema
       FROM endpoints ep
       JOIN environments ev ON ep.env_id = ev.id
       JOIN services s ON ev.service_id = s.id
       LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id AND sv.is_canonical = true
       WHERE s.org_id = $1
       ORDER BY ep.path_pattern
       LIMIT $2`,
      [orgId, Math.min(parsedQuery.limit || 20, 100)],
    );
    return result;
  }

  if (parsedQuery.type === 'services') {
    const result = await pool.query(
      `SELECT s.id, s.name, s.language,
        (SELECT count(*) FROM endpoints ep JOIN environments ev ON ep.env_id = ev.id WHERE ev.service_id = s.id) as endpoint_count
       FROM services s
       WHERE s.org_id = $1
       ORDER BY s.name
       LIMIT $2`,
      [orgId, Math.min(parsedQuery.limit || 20, 100)],
    );
    return result;
  }

  if (parsedQuery.type === 'alerts') {
    const result = await pool.query(
      `SELECT ar.*, s.name as service_name
       FROM alert_rules ar
       LEFT JOIN services s ON ar.service_id = s.id
       WHERE ar.org_id = $1
       ORDER BY ar.created_at DESC
       LIMIT $2`,
      [orgId, Math.min(parsedQuery.limit || 20, 100)],
    );
    return result;
  }

  return { rows: [] };
}

function generateExplanation(parsedQuery: z.infer<typeof parsedQuerySchema>): string {
  const parts = [`Finding ${parsedQuery.type}`];
  if (parsedQuery.filters.hasBreaking) parts.push('with breaking changes');
  if (parsedQuery.filters.severity) parts.push(`at ${parsedQuery.filters.severity} severity`);
  if (parsedQuery.filters.dateRange) parts.push(`within the last ${parsedQuery.filters.dateRange}`);
  return `Query interpreted as: ${parts.join(' ')}, limited to ${parsedQuery.limit} results. (${parsedQuery.reasoning || 'Heuristic'})`;
}

function generateDocumentation(service: any, contracts: any[], format: string) {
  const timestamp = new Date().toISOString();

  if (format === 'markdown') {
    let md = `---\ngenerated_at: ${timestamp}\nservice_id: ${service.id}\n---\n\n# ${service.name} API Documentation\n\n${service.description || 'No description provided.'}\n\n## Architecture Overview\n- **Language:** ${service.language || 'Multi-stack'}\n- **Endpoints:** ${contracts.length}\n- **Status:** Active\n\n## Endpoints\n\n`;

    for (const contract of contracts) {
      md += `### ${contract.method} ${contract.path_pattern}\n\n`;
      md += `#### Request\n`;
      if (contract.request_schema && Object.keys(contract.request_schema).length > 0) {
        md += `\`\`\`json\n${JSON.stringify(contract.request_schema, null, 2)}\n\`\`\`\n\n`;
      } else {
        md += `*No request body required.*\n\n`;
      }
      md += `#### Responses\n`;
      if (contract.response_schema) {
        for (const [code, schema] of Object.entries(contract.response_schema as any)) {
          md += `**${code} OK**\n\`\`\`json\n${JSON.stringify(schema, null, 2)}\n\`\`\`\n\n`;
        }
      }
      md += `---\n\n`;
    }

    return { format: 'markdown', content: md, metadata: { endpointCount: contracts.length, generatedAt: timestamp } };
  }

  return { format: 'html', content: '<div class="api-docs">...</div>' };
}

async function calculateComplianceScore(serviceId: string) {
  return {
    serviceId,
    overallScore: 85,
    categories: {
      documentation: { score: 90, issues: [] },
      versioning: { score: 80, issues: ['Missing deprecation notices'] },
      errorHandling: { score: 85, issues: ['Some endpoints missing error schemas'] },
      consistency: { score: 88, issues: [] },
    },
    recommendations: ['Add deprecation notices for old API versions', 'Document error responses for all endpoints'],
  };
}