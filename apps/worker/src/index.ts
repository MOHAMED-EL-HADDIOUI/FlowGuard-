import pg from 'pg';
import { Worker, Queue } from 'bullmq';
import Redis from 'ioredis';
import pino from 'pino';
import { z } from 'zod';
import { diffSchemas, type DiffInput } from '@flowguard/diff-engine';
import type { Change, Severity } from '@flowguard/contracts';
import { SEVERITY_NUMERIC } from '@flowguard/contracts';
import { startAlertWorker } from './alerts.js';
import { config } from './config.js';
import { EndpointCache } from './cache.js';
import {
  CONTRACT_ANALYSIS_CONCURRENCY,
  CONTRACT_ANALYSIS_RATE_LIMIT_MAX,
  CONTRACT_ANALYSIS_RATE_LIMIT_DURATION_MS,
  ALERT_DELIVERY_MAX_ATTEMPTS,
  ALERT_DELIVERY_BACKOFF_DELAY_MS,
  ALERT_DELIVERY_REMOVE_ON_COMPLETE_COUNT,
  ALERT_DELIVERY_REMOVE_ON_FAIL_COUNT,
} from './constants.js';

// ─── Config ────────────────────────────────────────────────────────────────

const logger = pino({
  level: config.LOG_LEVEL,
  transport:
    config.NODE_ENV === 'development'
      ? { target: 'pino-pretty', options: { colorize: true } }
      : undefined,
});

export const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 10 });

// ─── Redis-based Cache (replaces in-memory Map for horizontal scaling) ────

function createRedisConnection() {
  return new Redis(config.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

const redis = createRedisConnection();
const endpointCache = new EndpointCache(redis);

const alertFanoutQueue = new Queue('alert-fanout', {
  connection: createRedisConnection() as any,
});

// ─── Job Types & Zod Validation ────────────────────────────────────────────

const AnalyzeJobDataSchema = z.object({
  orgId: z.string().min(1),
  service: z.string().min(1),
  env: z.string().min(1),
  method: z.string().min(1),
  path: z.string().min(1),
  requestSchema: z.record(z.unknown()).nullable(),
  responseSchema: z.record(z.record(z.unknown())),
  schemaHash: z.string().min(1),
  capturedAt: z.string().min(1),
});

interface AnalyzeJobData extends z.infer<typeof AnalyzeJobDataSchema> {}

// ─── Ensure Service/Environment/Endpoint rows (with client for transactions) ─

async function ensureEndpointWithClient(
  client: pg.PoolClient,
  orgId: string,
  serviceName: string,
  envName: string,
  method: string,
  path: string,
): Promise<{ endpointId: string; serviceId: string }> {
  // Check Redis cache first
  const cached = await endpointCache.getIds(orgId, serviceName, envName, method, path);
  if (cached) {
    return cached;
  }

  // Upsert service
  const svcResult = await client.query(
    `INSERT INTO services (org_id, name, last_seen_at)
     VALUES ($1, $2, now())
     ON CONFLICT (org_id, name) DO UPDATE SET last_seen_at = now()
     RETURNING id`,
    [orgId, serviceName],
  );
  const serviceId = svcResult.rows[0].id;

  // Upsert environment
  const envResult = await client.query(
    `INSERT INTO environments (service_id, name)
     VALUES ($1, $2)
     ON CONFLICT (service_id, name) DO UPDATE SET name = $2
     RETURNING id`,
    [serviceId, envName],
  );
  const envId = envResult.rows[0]?.id;
  if (!envId) {
    throw new Error(`Failed to upsert environment for service ${serviceId}, env ${envName}`);
  }

  // Upsert endpoint
  const epResult = await client.query(
    `INSERT INTO endpoints (env_id, method, path_pattern, last_seen_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (env_id, method, path_pattern) DO UPDATE SET last_seen_at = now()
     RETURNING id`,
    [envId, method, path],
  );
  const endpointId = epResult.rows[0].id;

  // Cache the results in Redis
  await endpointCache.setIds(orgId, serviceName, envName, method, path, serviceId, endpointId);

  return { endpointId, serviceId };
}

// ─── Get highest severity ──────────────────────────────────────────────────

function getMaxSeverity(changes: Change[]): Severity {
  let max: Severity = 'INFO';
  for (const change of changes) {
    if (SEVERITY_NUMERIC[change.severity] > SEVERITY_NUMERIC[max]) {
      max = change.severity;
    }
  }
  return max;
}

// ─── Process Job ───────────────────────────────────────────────────────────

async function processContractAnalysis(data: AnalyzeJobData): Promise<void> {
  const { orgId, service, env, method, path, requestSchema, responseSchema, schemaHash, capturedAt } =
    data;

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    logger.info({ service, env, method, path }, 'Processing contract analysis');

    // 1. Ensure endpoint exists
    const { endpointId } = await ensureEndpointWithClient(client, orgId, service, env, method, path);

    // 2. Load canonical schema (FOR UPDATE prevents concurrent canonical swap race)
    const canonicalResult = await client.query(
      `SELECT id, request_schema, response_schema FROM schema_versions
       WHERE endpoint_id = $1 AND is_canonical = true
       FOR UPDATE`,
      [endpointId],
    );

    // 3. Store new schema version
    const newVersionResult = await client.query(
      `INSERT INTO schema_versions (endpoint_id, schema_hash, request_schema, response_schema, is_canonical, captured_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        endpointId,
        schemaHash,
        JSON.stringify(requestSchema ?? {}),
        JSON.stringify(responseSchema ?? {}),
        canonicalResult.rows.length === 0, // If no canonical exists, this becomes canonical
        capturedAt,
      ],
    );
    const newVersionId = newVersionResult.rows[0].id;

    // 4. If no prior schema → this is v1, done
    if (canonicalResult.rows.length === 0) {
      await client.query('COMMIT');
      logger.info({ endpointId, service, method, path }, 'First schema version stored as canonical');
      return;
    }

    const canonical = canonicalResult.rows[0];

    // 5. Run diff engine
    const prevInput: DiffInput = {
      request: canonical.request_schema as DiffInput['request'],
      response: canonical.response_schema as DiffInput['response'],
    };
    const nextInput: DiffInput = {
      request: (requestSchema ?? { type: 'object' }) as unknown as DiffInput['request'],
      response: responseSchema as unknown as DiffInput['response'],
    };

    const changes = diffSchemas(prevInput, nextInput);

    if (changes.length === 0) {
      await client.query('COMMIT');
      logger.info({ endpointId, service, method, path }, 'No schema changes detected');
      return;
    }

    // 6. Compute severity
    const maxSeverity = getMaxSeverity(changes);
    const hasBreaking = SEVERITY_NUMERIC[maxSeverity] >= SEVERITY_NUMERIC['HIGH'];

    logger.info(
      { endpointId, service, method, path, changeCount: changes.length, maxSeverity, hasBreaking },
      'Schema changes detected',
    );

    // 7. Update canonical: atomic single-statement unset old, then set new (within transaction)
    await client.query(
      `UPDATE schema_versions SET is_canonical = false WHERE is_canonical = true AND endpoint_id = $1`,
      [endpointId],
    );
    await client.query(`UPDATE schema_versions SET is_canonical = true WHERE id = $1`, [newVersionId]);

    // 8. Insert change_event
    await client.query(
      `INSERT INTO change_events (endpoint_id, prev_version_id, next_version_id, changes, severity_max, has_breaking)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [endpointId, canonical.id, newVersionId, JSON.stringify(changes), maxSeverity, hasBreaking],
    );

    await client.query('COMMIT');

    // 9. If BREAKING → enqueue to alert-fanout (outside transaction)
    if (hasBreaking) {
      await alertFanoutQueue.add('alert', {
        orgId,
        service,
        env,
        endpoint: `${method} ${path}`,
        changes,
        maxSeverity,
      }, {
        attempts: ALERT_DELIVERY_MAX_ATTEMPTS,
        backoff: { type: 'exponential', delay: ALERT_DELIVERY_BACKOFF_DELAY_MS },
        removeOnComplete: ALERT_DELIVERY_REMOVE_ON_COMPLETE_COUNT,
        removeOnFail: ALERT_DELIVERY_REMOVE_ON_FAIL_COUNT,
      });
      logger.warn({ service, method, path, maxSeverity }, 'Breaking change detected! Alert queued.');
    }
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error({ error: err }, 'Transaction failed, rolled back');
    throw err; // Re-throw to let BullMQ handle retry
  } finally {
    client.release();
  }
}

// ─── Worker Setup ──────────────────────────────────────────────────────────

async function main() {
  logger.info('Starting FlowGuard Worker...');

  const worker = new Worker<AnalyzeJobData>(
    'contract-analysis',
    async (job) => {
      const parsed = AnalyzeJobDataSchema.safeParse(job.data);
      if (!parsed.success) {
        logger.error({ jobId: job.id, errors: parsed.error.format() }, 'Invalid job data');
        throw new Error(`Invalid job data: ${parsed.error.message}`);
      }
      await processContractAnalysis(parsed.data);
    },
    {
      connection: createRedisConnection() as any,
      concurrency: CONTRACT_ANALYSIS_CONCURRENCY,
      limiter: {
        max: CONTRACT_ANALYSIS_RATE_LIMIT_MAX,
        duration: CONTRACT_ANALYSIS_RATE_LIMIT_DURATION_MS,
      },
    },
  );

  const alertWorker = startAlertWorker(createRedisConnection());

  worker.on('completed', (job) => {
    logger.debug({ jobId: job.id }, 'Job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, error: err.message }, 'Job failed');
  });

  // Graceful shutdown
  const shutdown = async () => {
    logger.info('Shutting down worker...');
    await worker.close();
    await alertWorker.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  logger.info('Worker ready - listening on contract-analysis queue');
}

main().catch((err) => {
  logger.error(err, 'Worker failed to start');
  process.exit(1);
});
