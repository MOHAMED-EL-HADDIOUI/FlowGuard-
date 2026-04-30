import Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';

export function initSentry() {
  if (!process.env.SENTRY_DSN) {
    console.warn('SENTRY_DSN not configured - error tracking disabled');
    return;
  }

  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',

    // Performance monitoring
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,

    // Profiling
    profilesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
    integrations: [
      nodeProfilingIntegration(),
    ],

    // Release tracking
    release: process.env.GIT_COMMIT || 'unknown',

    // Filter sensitive data
    beforeSend(event, hint) {
      // Remove sensitive headers
      if (event.request?.headers) {
        delete event.request.headers['x-api-key'];
        delete event.request.headers['authorization'];
        delete event.request.headers['cookie'];
      }

      // Remove sensitive query params
      if (event.request?.query_string) {
        const params = new URLSearchParams(event.request.query_string);
        if (params.has('api_key')) params.delete('api_key');
        if (params.has('token')) params.delete('token');
        event.request.query_string = params.toString();
      }

      return event;
    },

    // Ignore expected errors
    ignoreErrors: [
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'AbortError',
    ],
  });

  console.log('Sentry initialized for error tracking');
}

// Helper to capture errors with context
export function captureError(error: Error, context?: {
  userId?: string;
  orgId?: string;
  requestId?: string;
  endpoint?: string;
  [key: string]: any;
}) {
  Sentry.withScope((scope) => {
    if (context) {
      // Set user context
      if (context.userId || context.orgId) {
        scope.setUser({
          id: context.userId,
          orgId: context.orgId,
        });
      }

      // Set tags for filtering
      if (context.endpoint) scope.setTag('endpoint', context.endpoint);
      if (context.requestId) scope.setTag('request_id', context.requestId);

      // Set extra context
      Object.entries(context).forEach(([key, value]) => {
        if (!['userId', 'orgId', 'requestId', 'endpoint'].includes(key)) {
          scope.setExtra(key, value);
        }
      });
    }

    Sentry.captureException(error);
  });
}

// Helper to capture messages (non-errors)
export function captureMessage(message: string, level: 'info' | 'warning' | 'error' = 'info', context?: Record<string, any>) {
  Sentry.withScope((scope) => {
    if (context) {
      Object.entries(context).forEach(([key, value]) => {
        scope.setExtra(key, value);
      });
    }

    Sentry.captureMessage(message, level);
  });
}

// Export Sentry for direct use
export { Sentry };
