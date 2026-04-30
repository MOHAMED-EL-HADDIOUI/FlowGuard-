import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';

const createSlaSchema = z.object({
  name: z.string().min(1).max(100),
  serviceId: z.string().uuid().optional(),
  metrics: z.object({
    availability: z.number().min(0).max(100),
    latencyP99: z.number().positive().optional(),
    latencyP95: z.number().positive().optional(),
    errorRate: z.number().min(0).max(100).optional(),
  }),
  thresholds: z.object({
    warning: z.number().min(0).max(100),
    breach: z.number().min(0).max(100),
  }),
});

const reportBreachSchema = z.object({
  type: z.string().min(1).max(50),
  severity: z.enum(['critical', 'high', 'medium', 'low']),
  description: z.string().min(1).max(2000),
  startTime: z.string().datetime(),
  endTime: z.string().datetime().optional(),
});

/**
 * SLA Monitoring & Alerts
 * - SLA definition and tracking
 * - Performance metrics
 * - Compliance reporting
 * - Breach notifications
 */
export async function slaRoutes(fastify: FastifyInstance) {

  // ── Create SLA Definition ──────────────────────────────────────────────────
  fastify.post('/organizations/:orgId/slas', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    const parseResult = createSlaSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.errors.map(e => e.message).join(', ') },
      });
    }
    const { name, serviceId, metrics, thresholds } = parseResult.data;

    const result = await pool.query(
      `INSERT INTO sla_definitions
      (org_id, service_id, name, metrics, thresholds)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *`,
      [orgId, serviceId || null, name, JSON.stringify(metrics), JSON.stringify(thresholds)]
    );

    reply.status(201).send(result.rows[0]);
  });

  // ── List SLAs ──────────────────────────────────────────────────────────────
  fastify.get('/organizations/:orgId/slas', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };
    const { serviceId } = request.query as { serviceId?: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    let query = `SELECT * FROM sla_definitions WHERE org_id = $1`;
    const params: any[] = [orgId];

    if (serviceId) {
      query += ` AND (service_id = $2 OR service_id IS NULL)`;
      params.push(serviceId);
    }

    const result = await pool.query(query, params);

    reply.send(result.rows);
  });

  // ── Get SLA Compliance Report ──────────────────────────────────────────────
  fastify.get('/slas/:slaId/compliance', async (request, reply) => {
    const { slaId } = request.params as { slaId: string };
    const { period = '30d' } = request.query as { period?: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the SLA belongs to the authenticated user's org
    const slaCheck = await pool.query('SELECT org_id FROM sla_definitions WHERE id = $1', [slaId]);
    if (slaCheck.rows.length === 0 || slaCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    // Get SLA definition
    const slaResult = await pool.query(
      `SELECT * FROM sla_definitions WHERE id = $1`,
      [slaId]
    );

    if (slaResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'SLA not found' }});
    }

    const sla = slaResult.rows[0];
    const metrics = sla.metrics;
    const thresholds = sla.thresholds;

    // Calculate actual metrics for the period
    const actualMetrics = await calculateActualMetrics(sla.service_id, period);

    // Determine compliance
    const compliance = calculateCompliance(actualMetrics, metrics, thresholds);

    reply.send({
      slaId,
      name: sla.name,
      period,
      target: metrics,
      actual: actualMetrics,
      compliance,
      status: compliance.breached ? 'BREACHED' : compliance.warning ? 'WARNING' : 'COMPLIANT',
    });
  });

  // ── Get SLA History ────────────────────────────────────────────────────────
  fastify.get('/slas/:slaId/history', async (request, reply) => {
    const { slaId } = request.params as { slaId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the SLA belongs to the authenticated user's org
    const slaCheck = await pool.query('SELECT org_id FROM sla_definitions WHERE id = $1', [slaId]);
    if (slaCheck.rows.length === 0 || slaCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const historyResult = await pool.query(
      `SELECT * FROM sla_compliance_history
      WHERE sla_id = $1
      ORDER BY period_start DESC
      LIMIT 90`,
      [slaId]
    );

    reply.send({
      slaId,
      history: historyResult.rows,
    });
  });

  // ── Record SLA Breach ──────────────────────────────────────────────────────
  fastify.post('/slas/:slaId/breach', async (request, reply) => {
    const { slaId } = request.params as { slaId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the SLA belongs to the authenticated user's org
    const slaCheck = await pool.query('SELECT org_id FROM sla_definitions WHERE id = $1', [slaId]);
    if (slaCheck.rows.length === 0 || slaCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const parseResult = reportBreachSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.errors.map(e => e.message).join(', ') },
      });
    }
    const { type, severity, description, startTime, endTime } = parseResult.data;

    const result = await pool.query(
      `INSERT INTO sla_breaches
      (sla_id, type, severity, description, start_time, end_time)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *`,
      [slaId, type, severity, description, startTime, endTime || null]
    );

    // Notify stakeholders
    await notifySlaBreach(result.rows[0]);

    reply.status(201).send(result.rows[0]);
  });

  // ── Get SLA Dashboard ──────────────────────────────────────────────────────
  fastify.get('/organizations/:orgId/sla-dashboard', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    // Get all SLAs with current status
    const slasResult = await pool.query(
      `SELECT
      sd.id,
      sd.name,
      sd.metrics,
      sd.thresholds,
      s.name as service_name,
      COUNT(sb.id) FILTER (WHERE sb.end_time IS NULL) as active_breaches,
      AVG(sch.compliance_score) as avg_compliance
      FROM sla_definitions sd
      LEFT JOIN services s ON sd.service_id = s.id
      LEFT JOIN sla_breaches sb ON sd.id = sb.sla_id
      LEFT JOIN sla_compliance_history sch ON sd.id = sch.sla_id
      WHERE sd.org_id = $1
      GROUP BY sd.id, sd.name, sd.metrics, sd.thresholds, s.name`,
      [orgId]
    );

    const summary = {
      total: slasResult.rows.length,
      compliant: slasResult.rows.filter((r: any) => !r.active_breaches).length,
      breached: slasResult.rows.filter((r: any) => r.active_breaches > 0).length,
      avgCompliance: slasResult.rows.reduce((sum: number, r: any) => sum + (r.avg_compliance || 0), 0) / slasResult.rows.length || 0,
    };

    reply.send({
      summary,
      slas: slasResult.rows,
    });
  });
}

/**
 * Calculate actual metrics from captured data
 */
async function calculateActualMetrics(serviceId: string | null, period: string) {
  // This would query actual performance data
  // For now, return mock data
  return {
    availability: 99.95,
    latencyP99: 250,
    latencyP95: 150,
    errorRate: 0.02,
  };
}

/**
 * Calculate compliance based on actual vs target metrics
 */
function calculateCompliance(actual: any, target: any, thresholds: any) {
  const issues: string[] = [];
  let warning = false;
  let breached = false;

  // Check availability
  if (actual.availability < target.availability) {
    const gap = target.availability - actual.availability;
    if (gap >= thresholds.breach) {
      breached = true;
      issues.push(`Availability ${actual.availability}% below target ${target.availability}%`);
    } else if (gap >= thresholds.warning) {
      warning = true;
      issues.push(`Availability approaching target threshold`);
    }
  }

  // Check latency P99
  if (target.latencyP99 && actual.latencyP99 > target.latencyP99) {
    const gap = ((actual.latencyP99 - target.latencyP99) / target.latencyP99) * 100;
    if (gap >= thresholds.breach) {
      breached = true;
      issues.push(`P99 latency ${actual.latencyP99}ms exceeds target ${target.latencyP99}ms`);
    } else if (gap >= thresholds.warning) {
      warning = true;
      issues.push(`P99 latency approaching threshold`);
    }
  }

  // Check error rate
  if (target.errorRate !== undefined && actual.errorRate > target.errorRate) {
    const gap = actual.errorRate - target.errorRate;
    if (gap >= thresholds.breach / 100) {
      breached = true;
      issues.push(`Error rate ${actual.errorRate}% exceeds target ${target.errorRate}%`);
    } else if (gap >= thresholds.warning / 100) {
      warning = true;
      issues.push(`Error rate approaching threshold`);
    }
  }

  return {
    score: breached ? 0 : warning ? 50 : 100,
    warning,
    breached,
    issues,
  };
}

/**
 * Notify stakeholders of SLA breach
 */
async function notifySlaBreach(breach: any) {
  // Send notifications via configured channels
  await pool.query(
    `INSERT INTO sla_notifications (breach_id, status)
    VALUES ($1, 'pending')`,
    [breach.id]
  );
}
