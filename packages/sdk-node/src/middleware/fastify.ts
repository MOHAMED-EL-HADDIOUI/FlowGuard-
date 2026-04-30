import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { FlowGuardClient, type FlowGuardConfig } from '../client.js';

interface FastifyFlowGuardOptions {
  apiKey: string;
  service: string;
  env?: string;
  ingestUrl?: string;
  batchSize?: number;
  flushIntervalMs?: number;
  piiFields?: string[];
  debug?: boolean;
  ignore?: string[];
}

const fastifyFlowGuard: FastifyPluginAsync<FastifyFlowGuardOptions> = async (fastify, options) => {
  const client = new FlowGuardClient({
    apiKey: options.apiKey,
    service: options.service,
    env: options.env,
    ingestUrl: options.ingestUrl,
    batchSize: options.batchSize,
    flushIntervalMs: options.flushIntervalMs,
    piiFields: options.piiFields,
    debug: options.debug,
    ignore: options.ignore,
  });

  // Pre-compile ignore patterns
  const defaultIgnore = ['/health', '/healthz', '/metrics', '/ping', '/favicon.ico'];
  const ignoreList = options.ignore || defaultIgnore;
  const ignorePatterns = ignoreList.map(pattern => {
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexPattern = escaped
      .replace(/\\\*\\\*/g, '.*')
      .replace(/\\\*/g, '[^/]*');
    return new RegExp(`^${regexPattern}$`);
  });

  const shouldIgnore = (path: string): boolean => {
    return ignorePatterns.some(pattern => pattern.test(path));
  };

  // Get the route path without query string for pattern matching
  const getRoutePath = (request: any): string => {
    // Prefer Fastify's registered route pattern (e.g., /api/users/:id)
    if (request.routePath) return request.routePath;
    // Fallback: strip query string from URL
    const url = request.url || '/';
    return url.split('?')[0];
  };

  // Add onRequest hook to capture request start time
  fastify.addHook('onRequest', (request, reply, done) => {
    if (shouldIgnore(getRoutePath(request))) {
      done();
      return;
    }
    (request as any).__flowguardStartTime = process.hrtime();
    done();
  });

  // Add onResponse hook to capture and record
  fastify.addHook('onResponse', (request, reply, done) => {
    if (shouldIgnore(getRoutePath(request))) {
      done();
      return;
    }

    try {
      const startTime = (request as any).__flowguardStartTime;
      if (!startTime) {
        done();
        return;
      }

      const diff = process.hrtime(startTime);
      const latencyMs = Math.round(diff[0] * 1000 + diff[1] / 1000000);

      // Get request body (already parsed by Fastify)
      const requestBody = (request as any).body;

      // Get response body from reply
      const responseBody = (reply as any).raw.__flowguardBody || (reply as any).body;

      // Normalize path parameters
      const normalizedPath = normalizePath(getRoutePath(request), request.params as Record<string, any>);

      client.record({
        method: request.method,
        path: normalizedPath,
        requestBody,
        responseBody,
        statusCode: reply.statusCode,
        startTime,
      });
    } catch (err) {
      if (options.debug) {
        fastify.log.error({ err }, '[FlowGuard] Capture error');
      }
    }

    done();
  });

  // Graceful shutdown hook
  fastify.addHook('onClose', async () => {
    await client.shutdown();
  });
};

/**
 * Normalize path by replacing actual parameter values with :paramName
 */
function normalizePath(rawPath: string, params: Record<string, any>): string {
  if (!params || Object.keys(params).length === 0) {
    return rawPath;
  }

  let normalizedPath = rawPath;
  const sortedParams = Object.keys(params).sort((a, b) => b.length - a.length);

  for (const paramName of sortedParams) {
    const paramValue = params[paramName];
    if (paramValue !== undefined && paramValue !== null) {
      const escapedValue = String(paramValue).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`/${escapedValue}(?=/|$)`, 'g');
      normalizedPath = normalizedPath.replace(regex, `/:${paramName}`);
    }
  }

  return normalizedPath;
}

export { fastifyFlowGuard };
export default fastifyFlowGuard;
