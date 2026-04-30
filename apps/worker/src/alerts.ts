import { Worker, Queue } from 'bullmq';
import Redis from 'ioredis';
import pino from 'pino';
import dns from 'node:dns/promises';
import { URL } from 'node:url';
import crypto from 'node:crypto';
import ipaddr from 'ipaddr.js';
import { z } from 'zod';
import { pool } from './index.js';
import { emailService } from './lib/email.js';
import { config } from './config.js';
import {
  ALERT_FANOUT_CONCURRENCY,
  ALERT_FANOUT_RATE_LIMIT_MAX,
  ALERT_FANOUT_RATE_LIMIT_DURATION_MS,
} from './constants.js';

const logger = pino({ name: 'alert-worker' });

/**
 * SSRF Protection: Resolve DNS, check IP against private ranges, then fetch using
 * the pinned IP with the original Host header to prevent DNS rebinding attacks.
 */
async function validateAndFetch(url: string, init?: RequestInit): Promise<Response> {
  const parsed = new URL(url);

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`SSRF protection: unsupported protocol ${parsed.protocol}`);
  }

  const addresses = await dns.resolve4(parsed.hostname).catch(() => [] as string[]);

  for (const addr of addresses) {
    const ip = ipaddr.parse(addr);
    if (
      ip.range() === 'private' ||
      ip.range() === 'loopback' ||
      ip.range() === 'linkLocal' ||
      ip.range() === 'uniqueLocal' ||
      ip.range() === 'unspecified'
    ) {
      throw new Error(`SSRF protection: ${addr} is a private/reserved address`);
    }
  }

  if (addresses.length === 0) {
    throw new Error(`Could not resolve hostname: ${parsed.hostname}`);
  }

  // Pin the resolved IP to prevent DNS rebinding between check and request
  const pinnedUrl = new URL(url);
  pinnedUrl.hostname = addresses[0];

  const response = await fetch(pinnedUrl.toString(), {
    ...init,
    headers: {
      ...(init?.headers || {}),
      'Host': parsed.host,
    },
  });

  return response;
}

// ─── Zod validation for alert job data ────────────────────────────────────

const alertDataSchema = z.object({
  orgId: z.string().uuid(),
  changeEventId: z.string().uuid().optional(),
  service: z.string().optional(),
  changes: z.array(z.any()),
  severityMax: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO']),
  deliveryId: z.string().optional(),
  test: z.boolean().optional(),
  env: z.string().optional(),
  endpoint: z.string().optional(),
  maxSeverity: z.string().optional(),
});

interface AlertData {
  orgId: string;
  service: string;
  env: string;
  endpoint: string;
  changes: any[];
  maxSeverity: string;
  changeEventId?: string;
  deliveryId?: string;
  test?: boolean;
}

/**
 * Send alert to Slack webhook
 */
async function sendSlackAlert(webhookUrl: string, data: AlertData): Promise<void> {
  const changeSummaries = data.changes.slice(0, 5).map((c) => {
    const firstChange = c.changes?.[0];
    return `• ${firstChange?.description || firstChange?.message || c.severity_max} change`;
  }).join('\n');

  const payload = {
    text: `🚨 FlowGuard Breaking Change Detected!`,
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `🚨 *Breaking Change in \`${data.service}\` (${data.env})*\nEndpoint: \`${data.endpoint}\`\nSeverity: *${data.maxSeverity}*`
        }
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: changeSummaries || 'Multiple schema changes detected'
        }
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "View in Dashboard" },
            url: `https://app.flowguard.dev/services/${data.service}`
          }
        ]
      }
    ]
  };

  const response = await validateAndFetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Slack webhook failed: ${response.status} ${response.statusText}`);
  }
}

/**
 * Send alert via email using AWS SES or SendGrid
 */
async function sendEmailAlert(to: string, data: AlertData): Promise<void> {
  logger.info({ to, service: data.service }, 'Sending email alert');

  // Transform changes to the format expected by emailService
  const changes = data.changes.map((c) => {
    const firstChange = c.changes?.[0];
    return {
      type: firstChange?.type || 'UNKNOWN',
      severity: c.severity_max || data.maxSeverity,
      path: firstChange?.path || 'unknown',
      message: firstChange?.description || firstChange?.message || 'Schema change detected',
    };
  });

  await emailService.sendBreakingChangeAlert({
    to,
    serviceName: data.service,
    endpoint: data.endpoint,
    changes,
    dashboardUrl: `${config.DASHBOARD_URL}/services/${data.service}`,
  });

  logger.info({ to, service: data.service }, 'Email alert sent successfully');
}

/**
 * Send alert to PagerDuty
 */
async function sendPagerDutyAlert(routingKey: string, data: AlertData): Promise<void> {
  const payload = {
    routing_key: routingKey,
    event_action: 'trigger',
    payload: {
      summary: `FlowGuard: Breaking change in ${data.service} (${data.endpoint})`,
      severity: data.maxSeverity.toLowerCase() as 'critical' | 'error' | 'warning' | 'info',
      source: 'flowguard',
      component: data.service,
      custom_details: {
        environment: data.env,
        endpoint: data.endpoint,
        changes: data.changes,
        dashboard_url: `https://app.flowguard.dev/services/${data.service}`
      }
    }
  };

  const response = await validateAndFetch('https://events.pagerduty.com/v2/enqueue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`PagerDuty alert failed: ${response.status}`);
  }
}

/**
 * Send alert to custom webhook
 */
async function sendWebhookAlert(url: string, data: AlertData, secret?: string): Promise<void> {
  if (!secret) {
    throw new Error('Webhook secret is required for webhook alerts. Set WEBHOOK_SECRET environment variable or configure webhook_secrets table.');
  }

  const payload = {
    event: 'breaking_change.detected',
    timestamp: new Date().toISOString(),
    data: {
      service: data.service,
      env: data.env,
      endpoint: data.endpoint,
      severity: data.maxSeverity,
      changes: data.changes,
      dashboardUrl: `https://app.flowguard.dev/services/${data.service}`
    }
  };

  const body = JSON.stringify(payload);
  const signature = generateHmacSignature(body, secret);

  const response = await validateAndFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-FlowGuard-Event': 'breaking_change',
      'X-FlowGuard-Signature': signature
    },
    body
  });

  if (!response.ok) {
    throw new Error(`Webhook delivery failed: ${response.status}`);
  }
}

/**
 * Generate HMAC signature for webhook verification
 */
function generateHmacSignature(payload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
}

/**
 * Start the alert fanout worker
 */
export function startAlertWorker(connection: Redis): Worker {
  const worker = new Worker<AlertData>(
    'alert-fanout',
    async (job) => {
      const data = job.data;

      if (data.test) {
        logger.info({ ruleId: data.deliveryId }, 'Processing test alert');
      } else {
        logger.info({ orgId: data.orgId, service: data.service }, 'Processing alert fanout');
      }

      // Get alert rules for this org
      let rulesQuery = `SELECT * FROM alert_rules WHERE org_id = $1 AND enabled = true`;
      let queryParams: any[] = [data.orgId];

      // If specific service, filter by service or global rules
      if (data.service) {
        rulesQuery = `SELECT * FROM alert_rules
          WHERE org_id = $1 AND enabled = true
          AND (service_id IS NULL OR service_id = (SELECT id FROM services WHERE name = $2))`;
        queryParams = [data.orgId, data.service];
      }

      const rulesResult = await pool.query(rulesQuery, queryParams);
      const rules = rulesResult.rows;

      if (rules.length === 0) {
        logger.debug({ orgId: data.orgId }, 'No alert rules configured');
        return;
      }

      const severityOrder = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

      for (const rule of rules) {
        // Per-rule error isolation: wrap each rule in try/catch, don't throw from loop
        try {
          // Check severity threshold - default to 0 (all alerts) if unknown
          const ruleMinSeverity = severityOrder[rule.min_severity as keyof typeof severityOrder] ?? 0;
          const changeSeverity = severityOrder[data.maxSeverity.toLowerCase() as keyof typeof severityOrder] ?? 0;

          if (changeSeverity < ruleMinSeverity) {
            logger.debug({ ruleId: rule.id }, 'Alert skipped: below severity threshold');
            continue;
          }
          const config = rule.config as Record<string, string>;

          switch (rule.channel) {
            case 'slack':
              if (config.webhookUrl) {
                // SSRF protection is handled by validateAndFetch inside sendSlackAlert
                await sendSlackAlert(config.webhookUrl, data);
              }
              break;

            case 'email':
              if (config.to) {
                await sendEmailAlert(config.to, data);
              }
              break;

            case 'webhook':
              if (config.url) {
                // Get webhook secret for this org if available
                const secretResult = await pool.query(
                  `SELECT secret_hash FROM webhook_secrets WHERE org_id = $1 AND revoked_at IS NULL LIMIT 1`,
                  [data.orgId]
                );
                const secret = secretResult.rows[0]?.secret_hash;
                await sendWebhookAlert(config.url, data, secret);
              }
              break;

            case 'pagerduty':
              if (config.routingKey) {
                await sendPagerDutyAlert(config.routingKey, data);
              }
              break;

            default:
              logger.warn({ ruleId: rule.id, channel: rule.channel }, 'Unknown alert channel');
          }

          // Record successful delivery
          if (data.deliveryId) {
            await pool.query(
              `UPDATE alert_deliveries SET status = 'sent', sent_at = now() WHERE id = $1`,
              [data.deliveryId]
            );
          } else if (data.changeEventId) {
            await pool.query(
              `INSERT INTO alert_deliveries (rule_id, change_event_id, status, sent_at)
               VALUES ($1, $2, 'sent', now())`,
              [rule.id, data.changeEventId]
            );
          }

          logger.info({ ruleId: rule.id, channel: rule.channel }, 'Alert delivered successfully');

        } catch (error: any) {
          logger.error(
            { ruleId: rule.id, channel: rule.channel, error: error.message },
            'Failed to deliver alert'
          );

          // Record failed delivery
          if (data.deliveryId) {
            await pool.query(
              `UPDATE alert_deliveries
               SET status = 'failed', attempt_count = attempt_count + 1, last_error = $1
               WHERE id = $2`,
              [error.message, data.deliveryId]
            );
          }

          // Don't throw - continue processing other rules
        }
      }
    },
    {
      connection: connection as any,
      concurrency: ALERT_FANOUT_CONCURRENCY,
      limiter: {
        max: ALERT_FANOUT_RATE_LIMIT_MAX,
        duration: ALERT_FANOUT_RATE_LIMIT_DURATION_MS,
      },
    }
  );

  worker.on('completed', (job) => {
    logger.debug({ jobId: job.id }, 'Alert job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, error: err.message }, 'Alert job failed');
  });

  return worker;
}
