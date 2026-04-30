import type { FastifyInstance, FastifyRequest } from 'fastify';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';
import { config } from '../config.js';

const MAX_SSE_CLIENTS_PER_ORG = 100;
const MAX_TOTAL_SSE_CLIENTS = 1000;

interface SseClient {
  request: FastifyRequest;
  reply: any;
  orgId: string;
  filters: SseFilters;
  lastEventId?: string;
}

interface SseFilters {
  services?: string[];
  severities?: string[];
  types?: string[];
}

const sseClients = new Map<string, SseClient[]>();

function getTotalClientCount(): number {
  let total = 0;
  for (const clients of sseClients.values()) {
    total += clients.length;
  }
  return total;
}

/**
 * Real-time Notifications via Server-Sent Events (SSE)
 */
export async function sseRoutes(fastify: FastifyInstance) {

  // ── SSE Stream Endpoint ────────────────────────────────────────────────────
  fastify.get('/stream', {
    schema: {
      headers: {
        type: 'object',
        properties: {
          authorization: { type: 'string' },
        },
        required: ['authorization'],
      },
      querystring: {
        type: 'object',
        properties: {
          services: { type: 'string' },
          severities: { type: 'string' },
        },
      },
    },
  }, async (request, reply) => {
    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    const { services, severities } = request.query as any;

    const filters: SseFilters = {
      services: services ? services.split(',') : undefined,
      severities: severities ? severities.split(',') : undefined,
    };

    // Enforce client limits
    const orgClients = sseClients.get(auth.orgId) || [];
    if (orgClients.length >= MAX_SSE_CLIENTS_PER_ORG || getTotalClientCount() >= MAX_TOTAL_SSE_CLIENTS) {
      return reply.status(429).send({ error: { code: 'TOO_MANY_CONNECTIONS', message: 'Maximum SSE connections reached' } });
    }

    // Set SSE headers
    reply.header('Content-Type', 'text/event-stream');
    reply.header('Cache-Control', 'no-cache');
    reply.header('Connection', 'keep-alive');
    reply.header('X-Accel-Buffering', 'no');

    // Create client entry
    const client: SseClient = {
      request,
      reply,
      orgId: auth.orgId,
      filters,
    };

    // Add to clients map
    if (!sseClients.has(auth.orgId)) {
      sseClients.set(auth.orgId, []);
    }
    sseClients.get(auth.orgId)!.push(client);

    // Send connection event
    sendSseEvent(reply, 'connected', {
      message: 'Connected to FlowGuard real-time stream',
      timestamp: new Date().toISOString(),
    });

    // Send heartbeat every 30 seconds
    const heartbeat = setInterval(() => {
      sendSseEvent(reply, 'heartbeat', {
        timestamp: new Date().toISOString(),
      });
    }, 30000);

    // Handle client disconnect — combine both close handlers
    request.raw.on('close', () => {
      clearInterval(heartbeat);
      const clients = sseClients.get(auth.orgId) || [];
      const index = clients.indexOf(client);
      if (index > -1) {
        clients.splice(index, 1);
        if (clients.length === 0) {
          sseClients.delete(auth.orgId);
        }
      }
      fastify.log.info({ orgId: auth.orgId }, 'SSE client disconnected');
    });

    // Keep connection open
    await new Promise<void>((resolve) => {
      request.raw.on('close', resolve);
    });
  });

  // ── Broadcast Event to Connected Clients (Internal Only) ──────────────────
  fastify.post('/internal/broadcast', async (request, reply) => {
    // Require internal auth via shared secret
    const internalSecret = request.headers['x-internal-secret'] as string;
    if (!config.WEBHOOK_SECRET || internalSecret !== config.WEBHOOK_SECRET) {
      return reply.status(403).send({ error: { code: 'FORBIDDEN', message: 'Invalid internal secret' } });
    }

    const { orgId, event, data } = request.body as {
      orgId: string;
      event: string;
      data: any;
    };

    // Validate required fields
    if (!orgId || !event) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'orgId and event are required' } });
    }

    const clients = sseClients.get(orgId) || [];

    for (const client of clients) {
      if (shouldSendToClient(client, data)) {
        sendSseEvent(client.reply, event, data);
      }
    }

    reply.send({ sent: clients.length });
  });

  // ── Get Recent Events (for catching up after disconnect) ───────────────────
  fastify.get('/events/recent', async (request, reply) => {
    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    const { since, limit = 50 } = request.query as { since?: string; limit?: number };

    // Clamp limit
    const safeLimit = Math.min(Math.max(1, limit), 200);

    const query = `
      SELECT ce.*, ep.method, ep.path_pattern, s.name as service_name
      FROM change_events ce
      JOIN endpoints ep ON ce.endpoint_id = ep.id
      JOIN environments ev ON ep.env_id = ep.id
      JOIN services s ON ev.service_id = s.id
      WHERE s.org_id = $1
      ${since ? 'AND ce.detected_at > $2' : ''}
      ORDER BY ce.detected_at DESC
      LIMIT $${since ? 3 : 2}
    `;

    const params: any[] = [auth.orgId];
    if (since) params.push(since);
    params.push(safeLimit);

    const result = await pool.query(query, params);

    reply.send({
      events: result.rows.map((row: any) => ({
        id: `evt_${row.id}`,
        type: 'change_detected',
        timestamp: row.detected_at,
        data: {
          service: {
            id: row.service_name,
            name: row.service_name,
          },
          endpoint: `${row.method} ${row.path_pattern}`,
          severity: row.severity_max,
          hasBreaking: row.has_breaking,
          changes: row.changes,
        },
      })),
    });
  });
}

/**
 * Send an SSE event to a client
 */
function sendSseEvent(reply: any, event: string, data: any) {
  const eventData = `event: ${event}\ndata: ${JSON.stringify(data)}\nid: ${Date.now()}\n\n`;
  reply.raw.write(eventData);
}

/**
 * Check if an event should be sent to a client based on filters
 */
function shouldSendToClient(client: SseClient, data: any): boolean {
  const { filters } = client;

  if (filters.services && data.service?.name) {
    if (!filters.services.includes(data.service.name)) {
      return false;
    }
  }

  if (filters.severities && data.severity) {
    if (!filters.severities.includes(data.severity.toLowerCase())) {
      return false;
    }
  }

  return true;
}

/**
 * Broadcast a change event to all connected clients
 * Called by the worker when a new change is detected
 */
export async function broadcastChangeEvent(
  fastify: FastifyInstance,
  orgId: string,
  changeData: any,
) {
  const clients = sseClients.get(orgId) || [];

  for (const client of clients) {
    if (shouldSendToClient(client, changeData)) {
      sendSseEvent(client.reply, 'change_detected', {
        id: `evt_${Date.now()}`,
        type: 'change_detected',
        timestamp: new Date().toISOString(),
        data: changeData,
      });
    }
  }

  fastify.log.info(
    { orgId, clients: clients.length, service: changeData.service },
    'Broadcast change event to SSE clients',
  );
}

/**
 * Broadcast a system event (maintenance, incidents, etc.)
 */
export async function broadcastSystemEvent(
  fastify: FastifyInstance,
  orgId: string,
  event: {
    type: string;
    title: string;
    message: string;
    severity: 'info' | 'warning' | 'error';
  },
) {
  const clients = sseClients.get(orgId) || [];

  for (const client of clients) {
    sendSseEvent(client.reply, 'system_event', {
      id: `sys_${Date.now()}`,
      ...event,
      timestamp: new Date().toISOString(),
    });
  }

  fastify.log.info(
    { orgId, clients: clients.length, event: event.type },
    'Broadcast system event to SSE clients',
  );
}