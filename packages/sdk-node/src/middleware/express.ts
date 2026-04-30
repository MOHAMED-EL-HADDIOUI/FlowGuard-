import type { Request, Response, NextFunction } from 'express';
import { FlowGuardClient, type FlowGuardConfig } from '../client.js';

let sharedClient: FlowGuardClient | null = null;
let sharedConfig: FlowGuardConfig | null = null;

/**
 * FlowGuard Express Middleware
 *
 * Intercepts traffic, infers schemas, and pushes to FlowGuard asynchronously.
 * Each call with a different config creates a new client. Same config reuses the existing one.
 */
export function flowguard(config: FlowGuardConfig) {
  const configKey = `${config.apiKey}:${config.service}:${config.ingestUrl}`;
  if (!sharedClient || !sharedConfig || `${sharedConfig.apiKey}:${sharedConfig.service}:${sharedConfig.ingestUrl}` !== configKey) {
    sharedClient = new FlowGuardClient(config);
    sharedConfig = config;
  }

  // Pre-compile ignore patterns for performance
  const ignorePatterns = (config.ignore || []).map(pattern => {
    // Convert glob-like patterns to regex
    // '/health' -> exact match
    // '/internal/*' -> prefix match
    // '/admin/**' -> deep prefix match
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexPattern = escaped
      .replace(/\\\*\\\*/g, '.*')  // ** -> .*
      .replace(/\\\*/g, '[^/]*');   // * -> [^/]*
    return new RegExp(`^${regexPattern}$`);
  });

  const shouldIgnore = (path: string): boolean => {
    return ignorePatterns.some(pattern => pattern.test(path));
  };

  return (req: Request, res: Response, next: NextFunction) => {
    // Skip ignored paths (health checks, metrics, internal routes)
    if (shouldIgnore(req.path)) {
      return next();
    }

    const startTime = process.hrtime();
    const originalJson = res.json;
    const originalSend = res.send;

    let capturedBody: any = null;

    // Overload res.json
    res.json = function(body: any) {
      capturedBody = body;
      return originalJson.call(this, body);
    };

    // Overload res.send
    res.send = function(body: any) {
      // If capturedBody is not set yet, try to parse this
      if (!capturedBody && typeof body === 'string') {
        try {
          capturedBody = JSON.parse(body);
        } catch {
          // not JSON, ignore for now
        }
      } else if (!capturedBody) {
        capturedBody = body;
      }
      return originalSend.call(this, body);
    };

    res.on('finish', () => {
      if (sharedClient) {
        // Normalize path parameters (e.g., /users/123 -> /users/:id)
        const normalizedPath = normalizePath(req.path, req.params);

        sharedClient.record({
          method: req.method,
          path: normalizedPath,
          requestBody: req.body,
          responseBody: capturedBody,
          statusCode: res.statusCode,
          startTime
        });
      }
    });

    next();
  };
}

/**
 * Normalize path by replacing actual parameter values with :paramName
 * Uses Express's req.params to identify which segments are parameters.
 */
function normalizePath(rawPath: string, params: Record<string, any>): string {
  if (!params || Object.keys(params).length === 0) {
    return rawPath;
  }

  let normalizedPath = rawPath;

  // Sort params by length (longest first) to avoid partial replacements
  const sortedParams = Object.keys(params).sort((a, b) => b.length - a.length);

  for (const paramName of sortedParams) {
    const paramValue = params[paramName];
    if (paramValue !== undefined && paramValue !== null) {
      // Replace the actual value with :paramName
      // Use word boundaries to avoid partial matches
      const escapedValue = String(paramValue).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`/${escapedValue}(?=/|$)`, 'g');
      normalizedPath = normalizedPath.replace(regex, `/:${paramName}`);
    }
  }

  return normalizedPath;
}

/**
 * Flush and shutdown FlowGuard
 */
export async function shutdown() {
  if (sharedClient) {
    await sharedClient.shutdown();
    sharedClient = null;
  }
}
