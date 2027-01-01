import type { FastifyInstance } from 'fastify';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';

/**
 * Organizations and Services Dashboard Routes
 */
export async function dashboardRoutes(fastify: FastifyInstance) {

  // ── List Services with health ───────────────────────────────────────────
  fastify.get('/organizations/:orgId/services', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };
    const { env, limit: rawLimit, cursor } = request.query as {
      env?: string;
      limit?: string;
      cursor?: string;
    };
    const limit = Math.min(Math.max(Number.parseInt(rawLimit ?? '50', 10) || 50, 1), 100);

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    if (auth.orgId !== orgId) {
      return reply.forbidden('You do not have access to this organization');
    }

    const result = await pool.query(
      `SELECT
        s.id, s.name, s.language, s.last_seen_at as "lastSeenAt",
        (s.last_seen_at > now() - interval '5 minutes') as "isInitialSync",
        (SELECT count(*) FROM endpoints ep
          JOIN environments ev ON ep.env_id = ev.id
          WHERE ev.service_id = s.id AND (ev.name = $2 OR $2 IS NULL)) as "endpointCount",
        (SELECT count(*) FROM change_events ce
          JOIN endpoints ep ON ce.endpoint_id = ep.id
          JOIN environments ev ON ep.env_id = ev.id
          WHERE ev.service_id = s.id AND ce.has_breaking = true
          AND ce.detected_at > now() - interval '30 days') as "breakingChanges30d"
      FROM services s
      WHERE s.org_id = $1
        AND ($3::uuid IS NULL OR s.id > $3::uuid)
      ORDER BY s.id
      LIMIT $4`,
      [orgId, env ?? null, cursor ?? null, limit + 1],
    );

    const hasMore = result.rows.length > limit;
    const services = result.rows.slice(0, limit);

    if (services.length === 0) {
      return reply.send({
        services: [],
        onboarding: {
          status: 'pending_first_ingest',
          steps: [
            { id: 'install_sdk', label: 'Install FlowGuard SDK', completed: false },
            { id: 'configure_api_key', label: 'Configure FLOWGUARD_API_KEY', completed: false },
            { id: 'first_request', label: 'Send your first API request', completed: false },
          ],
          quickStart: {
            node: 'npm install @flowguard/sdk-node',
            python: 'pip install flowguard-sdk',
            go: 'go get github.com/flowguard/sdk-go',
          },
        },
      });
    }

    return reply.send({
      services,
      nextCursor: hasMore ? services[services.length - 1].id : null,
    });
  });

  // ── Create Service ──────────────────────────────────────────────────────
  fastify.post('/organizations/:orgId/services', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };
    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    if (auth.orgId !== orgId) {
      return reply.forbidden('You do not have access to this organization');
    }

    const body = (request.body ?? {}) as { name?: unknown; description?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const description =
      typeof body.description === 'string' ? body.description.trim() : null;

    if (!name || name.length > 120) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Service name must contain between 1 and 120 characters',
        },
      });
    }

    const inserted = await pool.query(
      `INSERT INTO services (org_id, name, description, created_at)
       VALUES ($1, $2, $3, NOW())
       RETURNING id, name, description`,
      [orgId, name, description],
    );

    return reply.status(201).send({ service: inserted.rows[0] });
  });

  // ── Get Service Detail ──────────────────────────────────────────────────
  fastify.get('/services/:serviceId', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    const svcResult = await pool.query(
      `SELECT s.*, o.name as "organizationName",
        (s.last_seen_at > now() - interval '5 minutes') as "isInitialSync"
      FROM services s
      JOIN organizations o ON s.org_id = o.id
      WHERE s.id = $1`,
      [serviceId],
    );

    if (svcResult.rows.length === 0) {
      return reply.notFound('Service not found');
    }

    if (svcResult.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('You do not have access to this service');
    }

    const envsResult = await pool.query(
      `SELECT name, id as "envId" FROM environments WHERE service_id = $1`,
      [serviceId],
    );

    return reply.send({
      ...svcResult.rows[0],
      environments: envsResult.rows,
    });
  });

  // ── Get Endpoint Tree for Service ───────────────────────────────────────
  fastify.get('/services/:serviceId/contracts', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { env } = request.query as { env: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    if (!env) {
      return reply.badRequest('Env is required');
    }

    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const endpoints = await pool.query(
      `SELECT ep.id, ep.method, ep.path_pattern as path, ep.last_seen_at as "lastSeenAt",
        sv.request_schema as request, sv.response_schema as response
      FROM endpoints ep
      JOIN environments ev ON ep.env_id = ev.id
      LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id AND sv.is_canonical = true
      WHERE ev.service_id = $1 AND ev.name = $2`,
      [serviceId, env],
    );

    return reply.send({
      serviceId,
      env,
      endpoints: endpoints.rows,
    });
  });

  // ── Get Change History ───────────────────────────────────────────────────
  fastify.get('/services/:serviceId/changes', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const { limit = '20', offset = '0', severity } = request.query as {
      limit?: string;
      offset?: string;
      severity?: string;
    };
    const parsedLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 100);
    const parsedOffset = Math.max(Number.parseInt(offset, 10) || 0, 0);

    const changes = await pool.query(
      `SELECT ce.*, ep.method, ep.path_pattern as path
      FROM change_events ce
      JOIN endpoints ep ON ce.endpoint_id = ep.id
      JOIN environments ev ON ep.env_id = ev.id
      WHERE ev.service_id = $1
        AND ($4::text IS NULL OR ce.severity_max = $4)
      ORDER BY ce.detected_at DESC
      LIMIT $2 OFFSET $3`,
      [serviceId, parsedLimit, parsedOffset, severity ?? null],
    );

    return reply.send({
      changes: changes.rows,
      pagination: { offset: parsedOffset + changes.rows.length, hasMore: changes.rows.length === parsedLimit },
    });
  });

  // ── Acknowledge Change ───────────────────────────────────────────────────
  fastify.post('/changes/:changeId/acknowledge', async (request, reply) => {
    const { changeId } = request.params as { changeId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    const ownershipResult = await pool.query(
      `SELECT s.org_id FROM change_events ce
      JOIN endpoints ep ON ce.endpoint_id = ep.id
      JOIN environments ev ON ep.env_id = ep.id
      JOIN services s ON ev.service_id = s.id
      WHERE ce.id = $1`,
      [changeId],
    );

    if (ownershipResult.rows.length === 0 || ownershipResult.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    await pool.query(
      `UPDATE change_events SET acknowledged_at = now(), acknowledged_by = $1 WHERE id = $2`,
      [auth.apiKeyId, changeId],
    );

    return reply.send({ success: true });
  });

  // ── CI/CD Diff Endpoint (Primary usage for plugins) ──────────────────────
  fastify.get('/contracts/:serviceName/diff', async (request, reply) => {
    const { serviceName } = request.params as { serviceName: string };
    const { env, since } = request.query as { env: string; since: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    if (!env || !since) {
      return reply.badRequest('Env and Since are required');
    }

    const changes = await pool.query(
      `SELECT ce.changes, ce.severity_max, ce.detected_at, ep.method, ep.path_pattern as path
      FROM change_events ce
      JOIN endpoints ep ON ce.endpoint_id = ep.id
      JOIN environments ev ON ep.env_id = ev.id
      JOIN services s ON ev.service_id = s.id
      WHERE s.name = $1 AND ev.name = $2 AND ce.detected_at > $3 AND s.org_id = $4
      ORDER BY ce.detected_at DESC`,
      [serviceName, env, since, auth.orgId],
    );

    const summary = { critical: 0, high: 0, medium: 0, low: 0, info: 0, total: 0 };

    changes.rows.forEach(r => {
      summary.total += 1;
      const sev = r.severity_max.toLowerCase();
      if ((summary as any)[sev] !== undefined) (summary as any)[sev] += 1;
    });

    return reply.send({
      service: serviceName,
      env,
      since,
      hasBreakingChanges: summary.critical > 0 || summary.high > 0,
      summary,
      changes: changes.rows,
    });
  });

  // ── Dashboard Interactive Onboarding Guide ────────────────────────────────
  fastify.get('/onboarding/guide', async (request, reply) => {
    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    return reply.send({
      version: '1.0',
      steps: [
        { id: 'welcome', title: 'Welcome to FlowGuard', content: 'FlowGuard monitors your API contracts in real-time. Let\'s get you set up.', target: 'sidebar-services' },
        { id: 'api-keys', title: 'API Key Configuration', content: 'Generate your first API key in Settings to begin ingesting traffic.', target: 'sidebar-settings' },
        { id: 'breaking-changes', title: 'Breaking Change Detection', content: 'Once traffic is flowing, any contract violations will appear here with severity ratings.', target: 'dashboard-alerts' },
        { id: 'ai-insights', title: 'AI Query Engine', content: 'Use Natural Language to search through your global API history.', target: 'dashboard-ai-search' },
      ],
    });
  });
}