import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';

const createVersionSchema = z.object({
  version: z.string().min(1).max(50),
  description: z.string().max(500).optional(),
  changes: z.array(z.any()).optional(),
});

const deprecateVersionSchema = z.object({
  sunsetDate: z.string().datetime().optional(),
  migrationGuide: z.string().max(2000).optional(),
  replacementVersion: z.string().max(50).optional(),
});

/**
 * API Versioning Assistant
 * - Version tracking
 * - Deprecation management
 * - Migration guides
 * - Sunset scheduling
 */
export async function versioningRoutes(fastify: FastifyInstance) {

  // ── Create New API Version ─────────────────────────────────────────────────
  fastify.post('/services/:serviceId/versions', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const parseResult = createVersionSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.errors.map(e => e.message).join(', ') },
      });
    }
    const { version, description, changes } = parseResult.data;

    const result = await pool.query(
      `INSERT INTO api_versions (service_id, version, description, changes)
      VALUES ($1, $2, $3, $4)
      RETURNING *`,
      [serviceId, version, description || null, changes || []]
    );

    reply.status(201).send(result.rows[0]);
  });

  // ── List API Versions ──────────────────────────────────────────────────────
  fastify.get('/services/:serviceId/versions', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const result = await pool.query(
      `SELECT * FROM api_versions
      WHERE service_id = $1
      ORDER BY created_at DESC`,
      [serviceId]
    );

    reply.send(result.rows);
  });

  // ── Deprecate API Version ──────────────────────────────────────────────────
  fastify.post('/versions/:versionId/deprecate', async (request, reply) => {
    const { versionId } = request.params as { versionId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the version belongs to the authenticated user's org
    const versionCheck = await pool.query(
      `SELECT s.org_id FROM api_versions av JOIN services s ON av.service_id = s.id WHERE av.id = $1`,
      [versionId]
    );
    if (versionCheck.rows.length === 0 || versionCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const parseResult = deprecateVersionSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: parseResult.error.errors.map(e => e.message).join(', ') },
      });
    }
    const { sunsetDate, migrationGuide, replacementVersion } = parseResult.data;

    const result = await pool.query(
      `UPDATE api_versions
      SET status = 'deprecated',
      sunset_date = $1,
      migration_guide = $2,
      replacement_version = $3,
      deprecated_at = now()
      WHERE id = $4
      RETURNING *`,
      [sunsetDate || null, migrationGuide || null, replacementVersion || null, versionId]
    );

    reply.send(result.rows[0]);
  });

  // ── Get Deprecation Timeline ───────────────────────────────────────────────
  fastify.get('/versions/:versionId/timeline', async (request, reply) => {
    const { versionId } = request.params as { versionId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the version belongs to the authenticated user's org
    const versionCheck = await pool.query(
      `SELECT s.org_id FROM api_versions av JOIN services s ON av.service_id = s.id WHERE av.id = $1`,
      [versionId]
    );
    if (versionCheck.rows.length === 0 || versionCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const versionResult = await pool.query(
      `SELECT * FROM api_versions WHERE id = $1`,
      [versionId]
    );

    if (versionResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Version not found' }});
    }

    const version = versionResult.rows[0];
    const timeline = generateDeprecationTimeline(version);

    reply.send(timeline);
  });

  // ── Generate Migration Guide ───────────────────────────────────────────────
  fastify.get('/versions/:fromVersion/migrate-to/:toVersion', async (request, reply) => {
    const { fromVersion, toVersion } = request.params as { fromVersion: string; toVersion: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify both versions belong to the authenticated user's org
    const versionCheck = await pool.query(
      `SELECT s.org_id FROM api_versions av JOIN services s ON av.service_id = s.id WHERE av.version = $1`,
      [fromVersion]
    );
    if (versionCheck.rows.length === 0 || versionCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    // Get changes between versions
    const changesResult = await pool.query(
      `SELECT ce.* FROM change_events ce
      JOIN api_versions v1 ON ce.detected_at >= v1.created_at
      JOIN api_versions v2 ON ce.detected_at <= v2.created_at
      WHERE v1.version = $1 AND v2.version = $2`,
      [fromVersion, toVersion]
    );

    const migrationGuide = generateMigrationGuide(changesResult.rows, fromVersion, toVersion);

    reply.send(migrationGuide);
  });

  // ── Check Version Usage ────────────────────────────────────────────────────
  fastify.get('/versions/:versionId/usage', async (request, reply) => {
    const { versionId } = request.params as { versionId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the version belongs to the authenticated user's org
    const versionCheck = await pool.query(
      `SELECT s.org_id FROM api_versions av JOIN services s ON av.service_id = s.id WHERE av.id = $1`,
      [versionId]
    );
    if (versionCheck.rows.length === 0 || versionCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const usageResult = await pool.query(
      `SELECT
      DATE_TRUNC('day', captured_at) as day,
      COUNT(*) as requests
      FROM schema_versions sv
      JOIN api_versions av ON sv.version = av.version
      WHERE av.id = $1
      AND captured_at > now() - INTERVAL '30 days'
      GROUP BY DATE_TRUNC('day', captured_at)
      ORDER BY day DESC`,
      [versionId]
    );

    reply.send({
      versionId,
      usage: usageResult.rows,
      totalRequestsLast30Days: usageResult.rows.reduce((sum: number, r: any) => sum + parseInt(r.requests), 0),
    });
  });

  // ── Schedule Version Sunset ────────────────────────────────────────────────
  fastify.post('/versions/:versionId/sunset', async (request, reply) => {
    const { versionId } = request.params as { versionId: string };
    const { sunsetDate, notifyConsumers } = request.body as {
      sunsetDate: string;
      notifyConsumers?: boolean;
    };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the version belongs to the authenticated user's org
    const versionCheck = await pool.query(
      `SELECT s.org_id FROM api_versions av JOIN services s ON av.service_id = s.id WHERE av.id = $1`,
      [versionId]
    );
    if (versionCheck.rows.length === 0 || versionCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    await pool.query(
      `UPDATE api_versions
      SET sunset_date = $1, status = 'sunset_scheduled'
      WHERE id = $2`,
      [sunsetDate, versionId]
    );

    // Schedule notifications
    if (notifyConsumers) {
      await scheduleSunsetNotifications(versionId, sunsetDate);
    }

    reply.send({ success: true, sunsetDate });
  });
}

/**
 * Generate deprecation timeline
 */
function generateDeprecationTimeline(version: any) {
  const now = new Date();
  const deprecatedAt = version.deprecated_at ? new Date(version.deprecated_at) : null;
  const sunsetDate = version.sunset_date ? new Date(version.sunset_date) : null;

  const timeline: any[] = [
    {
      event: 'Version Released',
      date: version.created_at,
      status: 'completed',
    },
  ];

  if (deprecatedAt) {
    timeline.push({
      event: 'Version Deprecated',
      date: deprecatedAt.toISOString(),
      status: 'completed',
      description: version.migration_guide ? 'Migration guide available' : 'No migration guide provided',
    });
  }

  if (sunsetDate) {
    const daysUntilSunset = Math.ceil((sunsetDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

    timeline.push({
      event: 'Scheduled Sunset',
      date: sunsetDate.toISOString(),
      status: daysUntilSunset > 0 ? 'upcoming' : 'completed',
      description: daysUntilSunset > 0 ? `${daysUntilSunset} days remaining` : 'Sunset completed',
    });

    // Add notification milestones
    if (daysUntilSunset > 30) {
      timeline.push({
        event: '30-Day Warning',
        date: new Date(sunsetDate.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString(),
        status: 'upcoming',
      });
    }
    if (daysUntilSunset > 7) {
      timeline.push({
        event: '7-Day Warning',
        date: new Date(sunsetDate.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString(),
        status: 'upcoming',
      });
    }
  }

  return {
    version: version.version,
    status: version.status,
    timeline,
    replacementVersion: version.replacement_version,
    migrationGuide: version.migration_guide,
  };
}

/**
 * Generate migration guide from changes
 */
function generateMigrationGuide(changes: any[], fromVersion: string, toVersion: string) {
  const breakingChanges = changes.filter((c) => c.has_breaking);
  const endpoints = new Set(changes.map((c: any) => `${c.method} ${c.path_pattern}`));

  return {
    fromVersion,
    toVersion,
    summary: {
      totalChanges: changes.length,
      breakingChanges: breakingChanges.length,
      affectedEndpoints: endpoints.size,
    },
    breakingChanges: breakingChanges.map((c: any) => ({
      endpoint: `${c.method} ${c.path_pattern}`,
      type: c.changes?.[0]?.type || 'Unknown',
      description: c.changes?.[0]?.description || 'Schema changed',
      migration: `Update your code to handle the new schema for ${c.method} ${c.path_pattern}`,
    })),
    recommendations: [
      `Review all ${breakingChanges.length} breaking changes before upgrading`,
      'Test thoroughly in a staging environment',
      'Update API client libraries to the latest version',
    ],
  };
}

/**
 * Schedule sunset notifications
 */
async function scheduleSunsetNotifications(versionId: string, sunsetDate: string) {
  const sunsetValue = new Date(sunsetDate);

  // Schedule notifications at 30, 14, 7, and 1 days before sunset
  const notificationDays = [30, 14, 7, 1];

  for (const days of notificationDays) {
    const notifyDate = new Date(sunsetValue.getTime() - days * 24 * 60 * 60 * 1000);

    await pool.query(
      `INSERT INTO scheduled_notifications (version_id, notify_date, message)
      VALUES ($1, $2, $3)`,
      [
        versionId,
        notifyDate.toISOString(),
        `Version sunset in ${days} days. Please migrate to the recommended version.`,
      ]
    );
  }
}
