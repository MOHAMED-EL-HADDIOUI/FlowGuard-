import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { pool } from '../db.js';

export interface AuditLogEntry {
  orgId: string;
  userId?: string;
  apiKeyId?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  details?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
}

/**
 * Audit logging plugin for Fastify
 * Logs all significant actions for compliance and debugging
 */
export default async function auditLogPlugin(fastify: FastifyInstance) {
  // Add audit log method to fastify instance
  fastify.decorate('auditLog', async (entry: AuditLogEntry) => {
    await createAuditLog(fastify, entry);
  });

  // Add hook to log all API requests (optional, can be filtered)
  fastify.addHook('onResponse', async (request, reply) => {
    // Only log significant requests (non-GET or specific paths)
    if (request.method === 'GET' && !request.url.includes('/webhooks')) {
      return;
    }

    // Skip health checks and static assets
    if (request.url === '/health' || request.url === '/favicon.ico') {
      return;
    }

    const orgId = (request as any).authContext?.orgId;
    const apiKeyId = (request as any).authContext?.apiKeyId;

    if (orgId) {
      await createAuditLog(fastify, {
        orgId,
        apiKeyId,
        action: `${request.method} ${request.url}`,
        resourceType: 'api_request',
        details: {
          statusCode: reply.statusCode,
          responseTime: reply.elapsedTime,
        },
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
      });
    }
  });
}

/**
 * Create an audit log entry
 */
async function createAuditLog(fastify: FastifyInstance, entry: AuditLogEntry): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO audit_logs (org_id, user_id, api_key_id, action, resource_type, resource_id, details, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        entry.orgId,
        entry.userId || null,
        entry.apiKeyId || null,
        entry.action,
        entry.resourceType,
        entry.resourceId || null,
        entry.details ? JSON.stringify(entry.details) : null,
        entry.ipAddress || null,
        entry.userAgent || null,
      ]
    );
  } catch (error) {
    // Don't fail the request if audit logging fails
    fastify.log.error({ error, entry }, 'Failed to create audit log');
  }
}

/**
 * Get audit logs for an organization
 */
export async function getAuditLogs(
  orgId: string,
  options: {
    limit?: number;
    offset?: number;
    action?: string;
    resourceType?: string;
    userId?: string;
    fromDate?: string;
    toDate?: string;
  } = {}
): Promise<any[]> {
  const {
    limit = 50,
    offset = 0,
    action,
    resourceType,
    userId,
    fromDate,
    toDate,
  } = options;

  const conditions: string[] = ['org_id = $1'];
  const params: any[] = [orgId];
  let paramIndex = 2;

  if (action) {
    conditions.push(`action ILIKE $${paramIndex++}`);
    params.push(`%${action}%`);
  }

  if (resourceType) {
    conditions.push(`resource_type = $${paramIndex++}`);
    params.push(resourceType);
  }

  if (userId) {
    conditions.push(`user_id = $${paramIndex++}`);
    params.push(userId);
  }

  if (fromDate) {
    conditions.push(`created_at >= $${paramIndex++}`);
    params.push(fromDate);
  }

  if (toDate) {
    conditions.push(`created_at <= $${paramIndex++}`);
    params.push(toDate);
  }

  const result = await pool.query(
    `SELECT al.*, u.email as user_email, ak.name as api_key_name
     FROM audit_logs al
     LEFT JOIN users u ON al.user_id = u.id
     LEFT JOIN api_keys ak ON al.api_key_id = ak.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY al.created_at DESC
     LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
    [...params, limit, offset]
  );

  return result.rows;
}

/**
 * Log specific actions
 */
export const auditActions = {
  API_KEY_CREATED: 'api_key.created',
  API_KEY_REVOKED: 'api_key.revoked',
  SERVICE_CREATED: 'service.created',
  SERVICE_DELETED: 'service.deleted',
  ALERT_RULE_CREATED: 'alert_rule.created',
  ALERT_RULE_UPDATED: 'alert_rule.updated',
  ALERT_RULE_DELETED: 'alert_rule.deleted',
  CHANGE_ACKNOWLEDGED: 'change.acknowledged',
  CHANGE_SNOOZED: 'change.snoozed',
  WEBHOOK_SECRET_ROTATED: 'webhook_secret.rotated',
  SETTINGS_UPDATED: 'settings.updated',
  MEMBER_INVITED: 'member.invited',
  MEMBER_REMOVED: 'member.removed',
  BILLING_UPDATED: 'billing.updated',
};
