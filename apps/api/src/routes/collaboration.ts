import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';

const createCommentSchema = z.object({
  content: z.string().min(1).max(2000),
});

const approvalRequestSchema = z.object({
  approverIds: z.array(z.string().uuid()).min(1).max(10),
});

const createTeamSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  memberIds: z.array(z.string().uuid()).optional(),
});

/**
 * Team Collaboration Features
 * - Comments on changes
 * - Change approvals
 * - Team notifications
 */
export async function collaborationRoutes(fastify: FastifyInstance) {

  // ── Add Comment to Change ──────────────────────────────────────────────────
  fastify.post('/changes/:changeId/comments', async (request, reply) => {
    const { changeId } = request.params as { changeId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the change event belongs to the authenticated user's org
    const changeCheck = await pool.query(
      `SELECT e.org_id FROM change_events ce JOIN endpoints e ON ce.endpoint_id = e.id JOIN environments env ON e.env_id = env.id JOIN services s ON env.service_id = s.id WHERE ce.id = $1`,
      [changeId]
    );
    if (changeCheck.rows.length === 0 || changeCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const parseResult = createCommentSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.errors.map(e => e.message).join(', ') },
      });
    }
    const { content } = parseResult.data;
    const { parentId } = request.body as { parentId?: string };

    const result = await pool.query(
      `INSERT INTO change_comments (change_event_id, parent_id, user_id, content)
      VALUES ($1, $2, $3, $4)
      RETURNING *`,
      [changeId, parentId || null, auth.apiKeyId, content]
    );

    reply.status(201).send(result.rows[0]);
  });

  // ── Get Comments for Change ────────────────────────────────────────────────
  fastify.get('/changes/:changeId/comments', async (request, reply) => {
    const { changeId } = request.params as { changeId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the change event belongs to the authenticated user's org
    const changeCheck = await pool.query(
      `SELECT s.org_id FROM change_events ce JOIN endpoints e ON ce.endpoint_id = e.id JOIN environments env ON e.env_id = env.id JOIN services s ON env.service_id = s.id WHERE ce.id = $1`,
      [changeId]
    );
    if (changeCheck.rows.length === 0 || changeCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const result = await pool.query(
      `SELECT cc.*, u.email, u.name
      FROM change_comments cc
      LEFT JOIN users u ON cc.user_id = u.id
      WHERE cc.change_event_id = $1
      ORDER BY cc.created_at ASC`,
      [changeId]
    );

    reply.send(result.rows);
  });

  // ── Request Change Approval ────────────────────────────────────────────────
  fastify.post('/changes/:changeId/approval-request', async (request, reply) => {
    const { changeId } = request.params as { changeId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the change event belongs to the authenticated user's org
    const changeCheck = await pool.query(
      `SELECT s.org_id FROM change_events ce JOIN endpoints e ON ce.endpoint_id = e.id JOIN environments env ON e.env_id = env.id JOIN services s ON env.service_id = s.id WHERE ce.id = $1`,
      [changeId]
    );
    if (changeCheck.rows.length === 0 || changeCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const parseResult = approvalRequestSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.errors.map(e => e.message).join(', ') },
      });
    }
    const { approverIds } = parseResult.data;
    const { message } = request.body as { message?: string };

    for (const approverId of approverIds) {
      await pool.query(
        `INSERT INTO change_approvals (change_event_id, approver_id, status, requested_at)
        VALUES ($1, $2, 'pending', now())
        ON CONFLICT (change_event_id, approver_id) DO NOTHING`,
        [changeId, approverId]
      );
    }

    reply.send({ success: true, requestedApprovals: approverIds.length });
  });

  // ── Approve/Reject Change ─────────────────────────────────────────────────
  fastify.post('/changes/:changeId/approval', async (request, reply) => {
    const { changeId } = request.params as { changeId: string };
    const { decision, comment } = request.body as { decision: 'approve' | 'reject'; comment?: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the change event belongs to the authenticated user's org
    const changeCheck = await pool.query(
      `SELECT s.org_id FROM change_events ce JOIN endpoints e ON ce.endpoint_id = e.id JOIN environments env ON e.env_id = env.id JOIN services s ON env.service_id = s.id WHERE ce.id = $1`,
      [changeId]
    );
    if (changeCheck.rows.length === 0 || changeCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const result = await pool.query(
      `UPDATE change_approvals
      SET status = $1, comment = $2, decided_at = now()
      WHERE change_event_id = $3 AND approver_id = $4
      RETURNING *`,
      [decision, comment || null, changeId, auth.apiKeyId]
    );

    reply.send(result.rows[0]);
  });

  // ── Get Approval Status ────────────────────────────────────────────────────
  fastify.get('/changes/:changeId/approvals', async (request, reply) => {
    const { changeId } = request.params as { changeId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the change event belongs to the authenticated user's org
    const changeCheck = await pool.query(
      `SELECT s.org_id FROM change_events ce JOIN endpoints e ON ce.endpoint_id = e.id JOIN environments env ON e.env_id = env.id JOIN services s ON env.service_id = s.id WHERE ce.id = $1`,
      [changeId]
    );
    if (changeCheck.rows.length === 0 || changeCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const result = await pool.query(
      `SELECT ca.*, u.email, u.name
      FROM change_approvals ca
      LEFT JOIN users u ON ca.approver_id = u.id
      WHERE ca.change_event_id = $1`,
      [changeId]
    );

    const approvals = result.rows;
    const summary = {
      total: approvals.length,
      approved: approvals.filter((a: any) => a.status === 'approved').length,
      rejected: approvals.filter((a: any) => a.status === 'rejected').length,
      pending: approvals.filter((a: any) => a.status === 'pending').length,
    };

    reply.send({ approvals, summary });
  });

  // ── Create Team ────────────────────────────────────────────────────────────
  fastify.post('/organizations/:orgId/teams', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the authenticated user belongs to this org
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    const parseResult = createTeamSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.errors.map(e => e.message).join(', ') },
      });
    }
    const { name, description, memberIds } = parseResult.data;

    const result = await pool.query(
      `INSERT INTO teams (org_id, name, description)
      VALUES ($1, $2, $3)
      RETURNING *`,
      [orgId, name, description || null]
    );

    const team = result.rows[0];

    // Add members
    if (memberIds?.length) {
      for (const memberId of memberIds) {
        await pool.query(
          `INSERT INTO team_members (team_id, user_id)
          VALUES ($1, $2)
          ON CONFLICT DO NOTHING`,
          [team.id, memberId]
        );
      }
    }

    reply.status(201).send(team);
  });

  // ── Get Teams ──────────────────────────────────────────────────────────────
  fastify.get('/organizations/:orgId/teams', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the authenticated user belongs to this org
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    const result = await pool.query(
      `SELECT t.*, COUNT(tm.user_id) as member_count
      FROM teams t
      LEFT JOIN team_members tm ON t.id = tm.team_id
      WHERE t.org_id = $1
      GROUP BY t.id`,
      [orgId]
    );

    reply.send(result.rows);
  });

  // ── Assign Team to Service ─────────────────────────────────────────────────
  fastify.post('/services/:serviceId/team', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { teamId } = request.body as { teamId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    await pool.query(
      `UPDATE services SET owner_team = $1 WHERE id = $2`,
      [teamId, serviceId]
    );

    reply.send({ success: true });
  });
}
