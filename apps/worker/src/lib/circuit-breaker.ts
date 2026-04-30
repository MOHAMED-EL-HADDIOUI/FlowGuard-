/**
 * Circuit Breaker Pattern Implementation
 * Prevents cascading failures when external services are down
 *
 * States:
 * - CLOSED: Normal operation, requests pass through
 * - OPEN: Too many failures, requests fail fast
 * - HALF_OPEN: Testing if service recovered
 */

type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

interface CircuitBreakerConfig {
  failureThreshold: number; // Number of failures before opening
  successThreshold: number; // Number of successes to close from half-open
  timeout: number; // Time in ms before attempting to close
  resetTimeout: number; // Time in ms to reset failure count
}

interface CircuitBreakerStats {
  state: CircuitState;
  failures: number;
  successes: number;
  lastFailureTime?: number;
  lastStateChange: number;
  totalRequests: number;
  totalFailures: number;
  totalSuccesses: number;
}

export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private failures = 0;
  private successes = 0;
  private lastFailureTime?: number;
  private lastStateChange = Date.now();
  private totalRequests = 0;
  private totalFailures = 0;
  private totalSuccesses = 0;

  constructor(
    private name: string,
    private config: CircuitBreakerConfig
  ) {}

  /**
   * Execute a function with circuit breaker protection
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    this.totalRequests++;

    // Check if circuit is open
    if (this.state === 'OPEN') {
      // Check if timeout has elapsed
      if (this.shouldAttemptReset()) {
        this.state = 'HALF_OPEN';
        this.lastStateChange = Date.now();
        console.log(`[CircuitBreaker:${this.name}] Transitioning to HALF_OPEN`);
      } else {
        throw new Error(`Circuit breaker is OPEN for ${this.name}`);
      }
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  /**
   * Handle successful request
   */
  private onSuccess() {
    this.totalSuccesses++;
    this.failures = 0;

    if (this.state === 'HALF_OPEN') {
      this.successes++;
      if (this.successes >= this.config.successThreshold) {
        this.state = 'CLOSED';
        this.successes = 0;
        this.lastStateChange = Date.now();
        console.log(`[CircuitBreaker:${this.name}] Transitioning to CLOSED`);
      }
    }
  }

  /**
   * Handle failed request
   */
  private onFailure() {
    this.totalFailures++;
    this.failures++;
    this.lastFailureTime = Date.now();

    if (this.state === 'HALF_OPEN') {
      // Immediately open on failure in half-open state
      this.state = 'OPEN';
      this.successes = 0;
      this.lastStateChange = Date.now();
      console.log(`[CircuitBreaker:${this.name}] Transitioning to OPEN (failure in HALF_OPEN)`);
    } else if (this.state === 'CLOSED') {
      // Open if threshold exceeded
      if (this.failures >= this.config.failureThreshold) {
        this.state = 'OPEN';
        this.lastStateChange = Date.now();
        console.log(`[CircuitBreaker:${this.name}] Transitioning to OPEN (threshold exceeded)`);
      }
    }
  }

  /**
   * Check if we should attempt to reset the circuit
   */
  private shouldAttemptReset(): boolean {
    if (!this.lastFailureTime) return false;
    return Date.now() - this.lastFailureTime >= this.config.timeout;
  }

  /**
   * Get current circuit breaker statistics
   */
  getStats(): CircuitBreakerStats {
    return {
      state: this.state,
      failures: this.failures,
      successes: this.successes,
      lastFailureTime: this.lastFailureTime,
      lastStateChange: this.lastStateChange,
      totalRequests: this.totalRequests,
      totalFailures: this.totalFailures,
      totalSuccesses: this.totalSuccesses,
    };
  }

  /**
   * Manually reset the circuit breaker
   */
  reset() {
    this.state = 'CLOSED';
    this.failures = 0;
    this.successes = 0;
    this.lastFailureTime = undefined;
    this.lastStateChange = Date.now();
    console.log(`[CircuitBreaker:${this.name}] Manually reset to CLOSED`);
  }

  /**
   * Check if circuit is open
   */
  isOpen(): boolean {
    return this.state === 'OPEN';
  }
}

/**
 * Pre-configured circuit breakers for external services
 */

// Slack webhook circuit breaker
export const slackCircuitBreaker = new CircuitBreaker('slack', {
  failureThreshold: 5, // Open after 5 failures
  successThreshold: 2, // Close after 2 successes
  timeout: 60000, // Try again after 1 minute
  resetTimeout: 300000, // Reset failure count after 5 minutes
});

// PagerDuty circuit breaker
export const pagerDutyCircuitBreaker = new CircuitBreaker('pagerduty', {
  failureThreshold: 3, // Open after 3 failures (more critical)
  successThreshold: 2,
  timeout: 30000, // Try again after 30 seconds
  resetTimeout: 300000,
});

// Generic webhook circuit breaker
export const webhookCircuitBreaker = new CircuitBreaker('webhook', {
  failureThreshold: 5,
  successThreshold: 2,
  timeout: 60000,
  resetTimeout: 300000,
});

// Email circuit breaker
export const emailCircuitBreaker = new CircuitBreaker('email', {
  failureThreshold: 10, // More tolerant for email
  successThreshold: 3,
  timeout: 120000, // Try again after 2 minutes
  resetTimeout: 600000, // Reset after 10 minutes
});

/**
 * Usage example:
 *
 * try {
 *   await slackCircuitBreaker.execute(async () => {
 *     await sendSlackNotification(webhookUrl, message);
 *   });
 * } catch (error) {
 *   if (error.message.includes('Circuit breaker is OPEN')) {
 *     // Circuit is open, log and skip
 *     console.warn('Slack circuit breaker is open, skipping notification');
 *   } else {
 *     // Actual error, handle accordingly
 *     throw error;
 *   }
 * }
 */
