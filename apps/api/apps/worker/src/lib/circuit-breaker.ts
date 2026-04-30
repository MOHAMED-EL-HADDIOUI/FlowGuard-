import CircuitBreaker from 'opossum';
import pino from 'pino';

const logger = pino({ name: 'circuit-breaker' });

export interface CircuitBreakerOptions {
  timeout?: number;
  errorThresholdPercentage?: number;
  resetTimeout?: number;
  name?: string;
}

/**
 * Create a circuit breaker for external service calls
 * Prevents cascade failures when external services are down
 */
export function createCircuitBreaker<T extends (...args: any[]) => Promise<any>>(
  fn: T,
  options: CircuitBreakerOptions = {}
): CircuitBreaker<Parameters<T>, ReturnType<T>> {
  const {
    timeout = 5000,
    errorThresholdPercentage = 50,
    resetTimeout = 30000,
    name = 'unnamed',
  } = options;

  const breaker = new CircuitBreaker(fn, {
    timeout,
    errorThresholdPercentage,
    resetTimeout,
    name,
  });

  // Log circuit breaker events
  breaker.on('open', () => {
    logger.warn({ name }, 'Circuit breaker opened - too many failures');
  });

  breaker.on('halfOpen', () => {
    logger.info({ name }, 'Circuit breaker half-open - testing service');
  });

  breaker.on('close', () => {
    logger.info({ name }, 'Circuit breaker closed - service recovered');
  });

  breaker.on('failure', (error) => {
    logger.debug({ name, error: error.message }, 'Circuit breaker recorded failure');
  });

  breaker.on('timeout', () => {
    logger.warn({ name }, 'Circuit breaker timeout');
  });

  breaker.on('fallback', (result) => {
    logger.info({ name }, 'Circuit breaker fallback executed');
  });

  return breaker;
}

/**
 * Get circuit breaker statistics
 */
export function getCircuitBreakerStats(breaker: CircuitBreaker<any, any>) {
  const stats = breaker.stats;
  return {
    name: breaker.name,
    state: breaker.opened ? 'open' : breaker.halfOpen ? 'half-open' : 'closed',
    failures: stats.failures,
    successes: stats.successes,
    timeouts: stats.timeouts,
    fallbacks: stats.fallbacks,
    rejects: stats.rejects,
    fires: stats.fires,
    latencyMean: stats.latencyMean,
    percentiles: {
      p50: stats.percentiles['0.5'],
      p90: stats.percentiles['0.9'],
      p99: stats.percentiles['0.99'],
    },
  };
}
