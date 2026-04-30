import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';
import { alertFanoutQueue } from '../queues.js';

/**
 * Alert Rules and Deliveries API Routes
 */
export async function alertRoutes(fastify: FastifyInstance) {

  // ── List Alert Rules ───────────────────────────────────────────────────────
  fastify.get('/organizations/:orgId/alert-rules', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    const result = await pool.query(
      `SELECT ar.*, s.name as "serviceName"
       FROM alert_rules ar
       LEFT JOIN services s ON ar.service_id = s.id
       WHERE ar.org_id = $1 AND ar.enabled = true
       ORDER BY ar.created_at DESC`,
      [orgId]
    );

    return reply.send({ rules: result.rows });
  });

  // ── Create Alert Rule ──────────────────────────────────────────────────────
  const createAlertRuleSchema = z.object({
    name: z.string().min(1),
    serviceId: z.string().uuid().optional(),
    channel: z.enum(['slack', 'email', 'pagerduty', 'webhook']),
    config: z.record(z.unknown()),
    minSeverity: z.enum(['critical', 'high', 'medium', 'low']).default('critical'),
  });

  fastify.post('/organizations/:orgId/alert-rules', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    const parseResult = createAlertRuleSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: parseResult.error.errors.map(e => e.message).join(', '),
        },
      });
    }

    const { name, serviceId, channel, config, minSeverity } = parseResult.data;

    const result = await pool.query(
      `INSERT INTO alert_rules (org_id, service_id, name, channel, config, min_severity)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [orgId, serviceId || null, name, channel, JSON.stringify(config), minSeverity]
    );

    return reply.status(201).send(result.rows[0]);
  });

  // ── Update Alert Rule ──────────────────────────────────────────────────────
  fastify.put('/alert-rules/:ruleId', async (request, reply) => {
    const { ruleId } = request.params as { ruleId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the alert rule belongs to the authenticated user's org
    const ruleCheck = await pool.query('SELECT org_id FROM alert_rules WHERE id = $1', [ruleId]);
    if (ruleCheck.rows.length === 0 || ruleCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const parseResult = createAlertRuleSchema.partial().safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: parseResult.error.errors.map(e => e.message).join(', '),
        },
      });
    }

    const updates = parseResult.data;
    const setClauses: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (updates.name !== undefined) {
      setClauses.push(`name = $${idx++}`);
      values.push(updates.name);
    }
    if (updates.serviceId !== undefined) {
      setClauses.push(`service_id = $${idx++}`);
      values.push(updates.serviceId);
    }
    if (updates.channel !== undefined) {
      setClauses.push(`channel = $${idx++}`);
      values.push(updates.channel);
    }
    if (updates.config !== undefined) {
      setClauses.push(`config = $${idx++}`);
      values.push(JSON.stringify(updates.config));
    }
    if (updates.minSeverity !== undefined) {
      setClauses.push(`min_severity = $${idx++}`);
      values.push(updates.minSeverity);
    }

    if (setClauses.length === 0) {
      return reply.status(400).send({ error: { code: 'INVALID_REQUEST', message: 'No fields to update' }});
    }

    setClauses.push(`updated_at = now()`);
    values.push(ruleId);

    const result = await pool.query(
      `UPDATE alert_rules SET ${setClauses.join(', ')} WHERE id = $${idx} RETURNING *`,
      values
    );

    return reply.send(result.rows[0]);
  });

  // ── Delete Alert Rule ──────────────────────────────────────────────────────
  fastify.delete('/alert-rules/:ruleId', async (request, reply) => {
    const { ruleId } = request.params as { ruleId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the alert rule belongs to the authenticated user's org
    const ruleCheck = await pool.query('SELECT org_id FROM alert_rules WHERE id = $1', [ruleId]);
    if (ruleCheck.rows.length === 0 || ruleCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    await pool.query(`DELETE FROM alert_rules WHERE id = $1`, [ruleId]);

    return reply.send({ success: true });
  });

  // ── Test Alert Rule ────────────────────────────────────────────────────────
  fastify.post('/alert-rules/:ruleId/test', async (request, reply) => {
    const { ruleId } = request.params as { ruleId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the alert rule belongs to the authenticated user's org
    const ruleCheck = await pool.query('SELECT org_id FROM alert_rules WHERE id = $1', [ruleId]);
    if (ruleCheck.rows.length === 0 || ruleCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const ruleResult = await pool.query(
      `SELECT * FROM alert_rules WHERE id = $1`,
      [ruleId]
    );

    if (ruleResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Alert rule not found' }});
    }

    const rule = ruleResult.rows[0];

    // Send a test alert to the queue
    await alertFanoutQueue.add('test-alert', {
      ruleId: rule.id,
      channel: rule.channel,
      config: rule.config,
      test: true,
    });

    return reply.send({ 
      success: true, 
      message: `Test alert sent to ${rule.channel}` 
    });
  });

  // ── List Alert Deliveries ──────────────────────────────────────────────────
  fastify.get('/alert-rules/:ruleId/deliveries', async (request, reply) => {
    const { ruleId } = request.params as { ruleId: string };
    const { limit = 20, offset = 0 } = request.query as any;

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the alert rule belongs to the authenticated user's org
    const ruleCheck = await pool.query('SELECT org_id FROM alert_rules WHERE id = $1', [ruleId]);
    if (ruleCheck.rows.length === 0 || ruleCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const result = await pool.query(
      `SELECT ad.*, ce.changes, ce.severity_max
       FROM alert_deliveries ad
       JOIN change_events ce ON ad.change_event_id = ce.id
       WHERE ad.rule_id = $1
       ORDER BY ad.created_at DESC
       LIMIT $2 OFFSET $3`,
      [ruleId, limit, offset]
    );

    return reply.send({ deliveries: result.rows });
  });

  // ── Retry Failed Delivery ──────────────────────────────────────────────────
  fastify.post('/alert-deliveries/:deliveryId/retry', async (request, reply) => {
    const { deliveryId } = request.params as { deliveryId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the delivery belongs to the authenticated user's org
    const deliveryCheck = await pool.query(
      `SELECT ar.org_id FROM alert_deliveries ad JOIN alert_rules ar ON ad.rule_id = ar.id WHERE ad.id = $1`,
      [deliveryId]
    );
    if (deliveryCheck.rows.length === 0 || deliveryCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const deliveryResult = await pool.query(
      `SELECT * FROM alert_deliveries WHERE id = $1`,
      [deliveryId]
    );

    if (deliveryResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Delivery not found' }});
    }

    const delivery = deliveryResult.rows[0];

    // Re-queue the alert
    await alertFanoutQueue.add('alert', {
      deliveryId: delivery.id,
      ruleId: delivery.rule_id,
      changeEventId: delivery.change_event_id,
      retry: true,
    });

    await pool.query(
      `UPDATE alert_deliveries SET status = 'pending', attempt_count = 0 WHERE id = $1`,
      [deliveryId]
    );

    return reply.send({ success: true, message: 'Alert re-queued for delivery' });
  });
}
