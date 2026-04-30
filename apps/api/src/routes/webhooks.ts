import crypto from 'node:crypto';
import { config } from '../config.js';
import dns from 'node:dns/promises';
import { URL } from 'node:url';
import ipaddr from 'ipaddr.js';
import type { FastifyInstance } from 'fastify';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';

/**
 * SSRF Protection: Validate that a URL is public and not pointing to internal/private IPs.
 */
async function validateSafeUrl(urlStr: string): Promise<boolean> {
  try {
    const url = new URL(urlStr);
    if (!['http:', 'https:'].includes(url.protocol)) return false;

    // Resolve hostname to IPs
    const addresses: string[] = await dns.resolve4(url.hostname).catch(() => []);
    if (addresses.length === 0) {
      // Handle literal IP in hostname
      if (ipaddr.isValid(url.hostname)) {
        addresses.push(url.hostname);
      } else {
        return false;
      }
    }

    for (const addr of addresses) {
      const ip = ipaddr.parse(addr);
      const range = ip.range();

      // Block loopback, link-local, and private ranges
      if (['loopback', 'linkLocal', 'private', 'uniqueLocal', 'unspecified'].includes(range)) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Webhook Signature Verification and Management
 */
export async function webhookRoutes(fastify: FastifyInstance) {

  // ── Verify Webhook Signature ───────────────────────────────────────────────
  fastify.post('/webhooks/verify', async (request, reply) => {
    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    const { payload, signature, secret } = request.body as {
      payload: string;
      signature: string;
      secret: string;
    };

    if (!payload || !signature || !secret) {
      return reply.status(400).send({
        error: {
          code: 'INVALID_REQUEST',
          message: 'Missing required fields: payload, signature, secret',
        },
      });
    }

    const isValid = verifyWebhookSignature(payload, signature, secret);

    reply.send({
      valid: isValid,
      verified: isValid,
      timestamp: new Date().toISOString(),
    });
  });

  // ── Get Webhook Secrets for Organization ───────────────────────────────────
  fastify.get('/organizations/:orgId/webhooks/secrets', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the authenticated user belongs to this org
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    // Get or create webhook secret for org
    let secretResult = await pool.query(
      `SELECT id, created_at, rotated_at FROM webhook_secrets WHERE org_id = $1 AND revoked_at IS NULL`,
      [orgId]
    );

    if (secretResult.rows.length === 0) {
      // Create new secret
      const secret = generateWebhookSecret();
      const secretHash = encryptWebhookSecret(secret);

      secretResult = await pool.query(
        `INSERT INTO webhook_secrets (org_id, secret_hash, prefix)
         VALUES ($1, $2, $3)
         RETURNING id, created_at`,
        [orgId, secretHash, `fgwhsec_${secret.slice(0, 8)}`]
      );

      // Return the secret only once (won't be shown again)
      return reply.send({
        secret,
        prefix: `fgwhsec_${secret.slice(0, 8)}...`,
        createdAt: secretResult.rows[0].created_at,
        warning: 'Store this secret securely. It will not be shown again.',
      });
    }

    // Return secret info (not the actual secret)
    reply.send({
      prefix: `fgwhsec_...`,
      createdAt: secretResult.rows[0].created_at,
      rotatedAt: secretResult.rows[0].rotated_at,
    });
  });

  // ── Rotate Webhook Secret ──────────────────────────────────────────────────
  fastify.post('/organizations/:orgId/webhooks/secrets/rotate', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };

    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    // IDOR check: verify the authenticated user belongs to this org
    if (auth.orgId !== orgId) {
      return reply.forbidden('Access denied');
    }

    // Revoke existing secret
    await pool.query(
      `UPDATE webhook_secrets SET revoked_at = now() WHERE org_id = $1 AND revoked_at IS NULL`,
      [orgId]
    );

    // Create new secret
    const secret = generateWebhookSecret();
    const secretHash = encryptWebhookSecret(secret);

    const result = await pool.query(
      `INSERT INTO webhook_secrets (org_id, secret_hash, prefix)
       VALUES ($1, $2, $3)
       RETURNING id, created_at`,
      [orgId, secretHash, `fgwhsec_${secret.slice(0, 8)}`]
    );

    reply.send({
      secret,
      prefix: `fgwhsec_${secret.slice(0, 8)}...`,
      createdAt: result.rows[0].created_at,
      warning: 'Store this secret securely. Update your webhook consumers with the new secret.',
    });
  });

  // ── Test Webhook Delivery ──────────────────────────────────────────────────
  fastify.post('/webhooks/test', async (request, reply) => {
    const auth = await authenticateApiKey(request, reply, 'admin');
    if (!auth) return;

    const { url, secret } = request.body as { url: string; secret?: string };

    if (!url) {
      return reply.status(400).send({
        error: { code: 'INVALID_REQUEST', message: 'Webhook URL is required' },
      });
    }

    // SSRF Check
    const isSafe = await validateSafeUrl(url);
    if (!isSafe) {
      return reply.status(400).send({
        error: { 
          code: 'UNSAFE_URL', 
          message: 'The provided URL is not allowed. Internal or private addresses are prohibited.' 
        },
      });
    }

    // Create test payload
    const testPayload = {
      event: 'webhook.test',
      timestamp: new Date().toISOString(),
      data: {
        message: 'This is a test webhook from FlowGuard',
        service: 'flowguard-webhook-test',
      },
    };

    const payloadString = JSON.stringify(testPayload);
    const signature = secret ? signWebhook(payloadString, secret) : '';

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-FlowGuard-Event': 'webhook.test',
          'X-FlowGuard-Timestamp': testPayload.timestamp,
          'X-FlowGuard-Signature': signature,
        },
        body: payloadString,
      });

      reply.send({
        success: response.ok,
        status: response.status,
        statusText: response.statusText,
        payload: testPayload,
        signature,
        headers: {
          'X-FlowGuard-Event': 'webhook.test',
          'X-FlowGuard-Timestamp': testPayload.timestamp,
          'X-FlowGuard-Signature': signature,
        },
      });
    } catch (error: any) {
      reply.send({
        success: false,
        error: error.message,
      });
    }
  });

  // ── Get Webhook Delivery Logs ──────────────────────────────────────────────
  fastify.get('/webhooks/deliveries', async (request, reply) => {
    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    const { limit = 50, status } = request.query as { limit?: number; status?: string };

    const query = `
      SELECT ad.*, ar.channel, ar.config, ce.endpoint_id
      FROM alert_deliveries ad
      JOIN alert_rules ar ON ad.rule_id = ar.id
      LEFT JOIN change_events ce ON ad.change_event_id = ce.id
      WHERE ar.org_id = $1
      ${status ? 'AND ad.status = $2' : ''}
      ORDER BY ad.created_at DESC
      LIMIT $${status ? 3 : 2}
    `;

    const params: any[] = [auth.orgId];
    if (status) params.push(status);
    params.push(limit);

    const result = await pool.query(query, params);

    reply.send({
      deliveries: result.rows.map((row: any) => ({
        id: row.id,
        channel: row.channel,
        status: row.status,
        attemptCount: row.attempt_count,
        lastError: row.last_error,
        sentAt: row.sent_at,
        createdAt: row.created_at,
      })),
    });
  });

  // ── Retry Failed Webhook Delivery ──────────────────────────────────────────
  fastify.post('/webhooks/deliveries/:deliveryId/retry', async (request, reply) => {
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

    // Reset delivery status for retry
    await pool.query(
      `UPDATE alert_deliveries 
       SET status = 'pending', attempt_count = 0, last_error = NULL
       WHERE id = $1`,
      [deliveryId]
    );

    // Re-queue the alert
    const { alertFanoutQueue } = await import('../queues.js');
    await alertFanoutQueue.add('alert', {
      deliveryId: delivery.id,
      retry: true,
    });

    reply.send({
      success: true,
      message: 'Webhook delivery re-queued for retry',
    });
  });
}

/**
 * Generate a new webhook secret
 */
function generateWebhookSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Encrypt a webhook secret for storage.
 * Uses AES-256-GCM with a key derived from WEBHOOK_SECRET.
 * The secret must be recoverable for HMAC signing.
 */
function encryptWebhookSecret(secret: string): string {
  const key = crypto.createHash('sha256').update(config.WEBHOOK_SECRET).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypt a webhook secret from storage.
 */
export function decryptWebhookSecret(encrypted: string): string {
  const [ivHex, authTagHex, dataHex] = encrypted.split(':');
  const key = crypto.createHash('sha256').update(config.WEBHOOK_SECRET).digest();
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const data = Buffer.from(dataHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return decipher.update(data) + decipher.final('utf8');
}

/**
 * Sign a webhook payload
 */
export function signWebhook(payload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
}

/**
 * Verify a webhook signature
 */
export function verifyWebhookSignature(payload: string, signature: string, secret: string): boolean {
  const expectedSignature = signWebhook(payload, secret);
  
  // Constant-time comparison
  const payloadBuffer = Buffer.from(expectedSignature);
  const signatureBuffer = Buffer.from(signature);
  
  if (payloadBuffer.length !== signatureBuffer.length) {
    return false;
  }
  
  return crypto.timingSafeEqual(payloadBuffer, signatureBuffer);
}

/**
 * Middleware to verify webhook signatures
 */
export function webhookSignatureMiddleware(secret: string) {
  return async (request: any, reply: any, done: any) => {
    const signature = request.headers['x-flowguard-signature'];
    const timestamp = request.headers['x-flowguard-timestamp'];
    
    if (!signature || !timestamp) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Missing webhook signature or timestamp' },
      });
    }

    // Check timestamp freshness (5 minutes)
    const now = Date.now();
    const webhookTime = new Date(timestamp as string).getTime();
    if (Math.abs(now - webhookTime) > 5 * 60 * 1000) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Webhook timestamp is too old' },
      });
    }

    // Get raw body for signature verification
    const rawBody = JSON.stringify(request.body);
    
    if (!verifyWebhookSignature(rawBody, signature, secret)) {
      return reply.status(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Invalid webhook signature' },
      });
    }

    done();
  };
}
