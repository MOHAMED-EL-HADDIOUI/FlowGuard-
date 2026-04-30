import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { Resource } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_DEPLOYMENT_ENVIRONMENT } from '@opentelemetry/semantic-conventions';
import { config } from './config.js';

/**
 * Initialize OpenTelemetry SDK for distributed tracing
 */
export const otelSDK = new NodeSDK({
  resource: new Resource({
    [ATTR_SERVICE_NAME]: config.SERVICE_NAME,
    [ATTR_DEPLOYMENT_ENVIRONMENT]: config.NODE_ENV,
  }),
  traceExporter: config.OTEL_EXPORTER_OTLP_ENDPOINT
    ? new OTLPTraceExporter({ url: config.OTEL_EXPORTER_OTLP_ENDPOINT })
    : undefined,
  instrumentations: [getNodeAutoInstrumentations({
    // Disable noisy instrumentations
    '@opentelemetry/instrumentation-fs': { enabled: false },
    '@opentelemetry/instrumentation-http': { enabled: true },
    '@opentelemetry/instrumentation-pg': { enabled: true },
    '@opentelemetry/instrumentation-ioredis': { enabled: true },
  })],
});

// Graceful shutdown
process.on('SIGTERM', () => {
  otelSDK.shutdown()
    .then(() => console.log('OTEL SDK shut down successfully'))
    .catch((error) => console.log('Error shutting down OTEL SDK', error))
    .finally(() => process.exit(0));
});
