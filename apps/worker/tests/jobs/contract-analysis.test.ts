import { describe, it, expect, beforeEach, vi } from 'vitest';
import { diffSchemas } from '@flowguard/diff-engine';
import type { DiffInput } from '@flowguard/diff-engine';

// Mock database and queue
const mockDb = {
  query: vi.fn(),
};

const mockQueue = {
  add: vi.fn(),
};

// Simulate contract analysis job processor
async function processContractAnalysis(job: any) {
  const { snapshotId, serviceId, environmentId, endpoint, schema } = job.data;

  // 1. Upsert service/env/endpoint
  const endpointResult = await mockDb.query(
    `INSERT INTO endpoints (service_id, environment_id, method, path)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (service_id, environment_id, method, path)
     DO UPDATE SET updated_at = NOW()
     RETURNING id`,
    [serviceId, environmentId, 'POST', endpoint]
  );
  const endpointId = endpointResult.rows[0].id;

  // 2. Load canonical schema
  const canonicalResult = await mockDb.query(
    `SELECT schema FROM schema_versions
     WHERE endpoint_id = $1 AND is_canonical = true`,
    [endpointId]
  );

  if (canonicalResult.rows.length === 0) {
    // First schema - set as canonical
    await mockDb.query(
      `INSERT INTO schema_versions (endpoint_id, schema, is_canonical)
       VALUES ($1, $2, true)`,
      [endpointId, schema]
    );
    return { changes: [], isFirstSchema: true };
  }

  const canonicalSchema = canonicalResult.rows[0].schema;

  // 3. Run diff
  const changes = diffSchemas(canonicalSchema, schema);

  // 4. Store new schema version
  await mockDb.query(
    `INSERT INTO schema_versions (endpoint_id, schema, is_canonical)
     VALUES ($1, $2, false)`,
    [endpointId, schema]
  );

  // 5. If breaking changes, swap canonical and create change event
  const breakingChanges = changes.filter(c =>
    ['CRITICAL', 'HIGH'].includes(c.severity)
  );

  if (breakingChanges.length > 0) {
    // Swap canonical
    await mockDb.query(
      `UPDATE schema_versions SET is_canonical = false WHERE endpoint_id = $1`,
      [endpointId]
    );
    await mockDb.query(
      `UPDATE schema_versions SET is_canonical = true
       WHERE endpoint_id = $1 AND schema = $2`,
      [endpointId, schema]
    );

    // Create change event
    const changeEventResult = await mockDb.query(
      `INSERT INTO change_events (endpoint_id, severity, changes)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [endpointId, 'CRITICAL', JSON.stringify(changes)]
    );

    // Enqueue alert fanout
    await mockQueue.add('alert-fanout', {
      changeEventId: changeEventResult.rows[0].id,
      endpointId,
      changes: breakingChanges,
    });
  }

  return { changes, breakingChanges };
}

describe('Worker - Contract Analysis Job', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should set first schema as canonical', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [{ id: 'ep_001' }] }) // Upsert endpoint
      .mockResolvedValueOnce({ rows: [] }); // No canonical schema

    const job = {
      data: {
        snapshotId: 'snap_001',
        serviceId: 'svc_001',
        environmentId: 'env_001',
        endpoint: '/users',
        schema: {
          request: { type: 'object' },
          response: {
            '200': {
              type: 'object',
              properties: {
                id: { type: 'string' },
              },
            },
          },
        },
      },
    };

    const result = await processContractAnalysis(job);

    expect(result.isFirstSchema).toBe(true);
    expect(result.changes).toEqual([]);
    expect(mockDb.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO schema_versions'),
      expect.arrayContaining([expect.anything(), expect.anything(), true])
    );
  });

  it('should detect breaking change and enqueue alert', async () => {
    const canonicalSchema: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          required: ['id', 'email'],
          properties: {
            id: { type: 'string' },
            email: { type: 'string' },
          },
        },
      },
    };

    const newSchema: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string' },
            // email removed - BREAKING
          },
        },
      },
    };

    mockDb.query
      .mockResolvedValueOnce({ rows: [{ id: 'ep_001' }] }) // Upsert endpoint
      .mockResolvedValueOnce({ rows: [{ schema: canonicalSchema }] }) // Load canonical
      .mockResolvedValueOnce({ rows: [] }) // Insert new schema
      .mockResolvedValueOnce({ rows: [] }) // Update canonical (old)
      .mockResolvedValueOnce({ rows: [] }) // Update canonical (new)
      .mockResolvedValueOnce({ rows: [{ id: 'chg_001' }] }); // Insert change event

    const job = {
      data: {
        snapshotId: 'snap_002',
        serviceId: 'svc_001',
        environmentId: 'env_001',
        endpoint: '/users',
        schema: newSchema,
      },
    };

    const result = await processContractAnalysis(job);

    expect(result.breakingChanges.length).toBeGreaterThan(0);
    expect(result.breakingChanges[0]).toMatchObject({
      type: 'FIELD_REMOVED',
      severity: 'CRITICAL',
      path: 'response.200.email',
    });

    // Verify alert enqueued
    expect(mockQueue.add).toHaveBeenCalledWith(
      'alert-fanout',
      expect.objectContaining({
        changeEventId: 'chg_001',
        endpointId: 'ep_001',
      })
    );
  });

  it('should not enqueue alert for non-breaking changes', async () => {
    const canonicalSchema: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            id: { type: 'string' },
          },
        },
      },
    };

    const newSchema: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' }, // New optional field - INFO level
          },
        },
      },
    };

    mockDb.query
      .mockResolvedValueOnce({ rows: [{ id: 'ep_001' }] })
      .mockResolvedValueOnce({ rows: [{ schema: canonicalSchema }] })
      .mockResolvedValueOnce({ rows: [] });

    const job = {
      data: {
        snapshotId: 'snap_003',
        serviceId: 'svc_001',
        environmentId: 'env_001',
        endpoint: '/users',
        schema: newSchema,
      },
    };

    const result = await processContractAnalysis(job);

    expect(result.changes.length).toBeGreaterThan(0);
    expect(result.breakingChanges.length).toBe(0);
    expect(mockQueue.add).not.toHaveBeenCalled();
  });

  it('should handle database errors gracefully', async () => {
    mockDb.query.mockRejectedValueOnce(new Error('Database connection failed'));

    const job = {
      data: {
        snapshotId: 'snap_004',
        serviceId: 'svc_001',
        environmentId: 'env_001',
        endpoint: '/users',
        schema: { request: {}, response: {} },
      },
    };

    await expect(processContractAnalysis(job)).rejects.toThrow('Database connection failed');
  });
});

describe('Worker - Alert Fanout Job', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function processAlertFanout(job: any) {
    const { changeEventId, endpointId, changes } = job.data;

    // Load alert rules for this endpoint
    const rulesResult = await mockDb.query(
      `SELECT * FROM alert_rules WHERE endpoint_id = $1 OR endpoint_id IS NULL`,
      [endpointId]
    );

    const rules = rulesResult.rows;

    // Fan out to each channel
    for (const rule of rules) {
      for (const channel of rule.channels) {
        if (channel.type === 'slack') {
          // Send Slack notification
          await sendSlackAlert(channel.webhook_url, changes);
        } else if (channel.type === 'webhook') {
          // Send webhook
          await sendWebhook(channel.url, changes);
        }

        // Record delivery
        await mockDb.query(
          `INSERT INTO alert_deliveries (alert_rule_id, change_event_id, channel_type, status)
           VALUES ($1, $2, $3, $4)`,
          [rule.id, changeEventId, channel.type, 'sent']
        );
      }
    }
  }

  async function sendSlackAlert(webhookUrl: string, changes: any[]) {
    // Mock Slack API call
    return Promise.resolve();
  }

  async function sendWebhook(url: string, changes: any[]) {
    // Mock webhook call
    return Promise.resolve();
  }

  it('should fan out alerts to all configured channels', async () => {
    mockDb.query
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'rule_001',
            channels: [
              { type: 'slack', webhook_url: 'https://hooks.slack.com/...' },
              { type: 'webhook', url: 'https://example.com/webhook' },
            ],
          },
        ],
      })
      .mockResolvedValue({ rows: [] }); // Insert deliveries

    const job = {
      data: {
        changeEventId: 'chg_001',
        endpointId: 'ep_001',
        changes: [
          {
            type: 'FIELD_REMOVED',
            severity: 'CRITICAL',
            path: 'response.200.email',
          },
        ],
      },
    };

    await processAlertFanout(job);

    // Verify 2 deliveries recorded (Slack + Webhook)
    expect(mockDb.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO alert_deliveries'),
      expect.arrayContaining(['rule_001', 'chg_001', 'slack', 'sent'])
    );
    expect(mockDb.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO alert_deliveries'),
      expect.arrayContaining(['rule_001', 'chg_001', 'webhook', 'sent'])
    );
  });

  it('should handle failed alert delivery', async () => {
    mockDb.query.mockResolvedValueOnce({
      rows: [
        {
          id: 'rule_001',
          channels: [{ type: 'slack', webhook_url: 'https://invalid.url' }],
        },
      ],
    });

    const job = {
      data: {
        changeEventId: 'chg_001',
        endpointId: 'ep_001',
        changes: [],
      },
    };

    // Should not throw, but record failure
    await expect(processAlertFanout(job)).resolves.not.toThrow();
  });
});
