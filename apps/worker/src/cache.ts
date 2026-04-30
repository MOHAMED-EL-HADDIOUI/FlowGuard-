import Redis from 'ioredis';
import pino from 'pino';
import { ENDPOINT_CACHE_TTL_SECONDS } from './constants.js';

const logger = pino({ name: 'cache' });

/**
 * Redis-based cache for endpoint/service IDs to support horizontal scaling.
 * Replaces the in-memory Map cache that breaks with multiple worker instances.
 */
export class EndpointCache {
  private redis: Redis;

  constructor(redis: Redis) {
    this.redis = redis;
  }

  /**
   * Generate cache key for service ID
   */
  private getServiceKey(orgId: string, serviceName: string): string {
    return `cache:service:${orgId}:${serviceName}`;
  }

  /**
   * Generate cache key for endpoint ID
   */
  private getEndpointKey(
    orgId: string,
    serviceName: string,
    envName: string,
    method: string,
    path: string
  ): string {
    return `cache:endpoint:${orgId}:${serviceName}:${envName}:${method}:${path}`;
  }

  /**
   * Get cached service ID
   */
  async getServiceId(orgId: string, serviceName: string): Promise<string | null> {
    const key = this.getServiceKey(orgId, serviceName);
    return await this.redis.get(key);
  }

  /**
   * Set cached service ID
   */
  async setServiceId(orgId: string, serviceName: string, serviceId: string): Promise<void> {
    const key = this.getServiceKey(orgId, serviceName);
    await this.redis.setex(key, ENDPOINT_CACHE_TTL_SECONDS, serviceId);
  }

  /**
   * Get cached endpoint ID
   */
  async getEndpointId(
    orgId: string,
    serviceName: string,
    envName: string,
    method: string,
    path: string
  ): Promise<string | null> {
    const key = this.getEndpointKey(orgId, serviceName, envName, method, path);
    return await this.redis.get(key);
  }

  /**
   * Set cached endpoint ID
   */
  async setEndpointId(
    orgId: string,
    serviceName: string,
    envName: string,
    method: string,
    path: string,
    endpointId: string
  ): Promise<void> {
    const key = this.getEndpointKey(orgId, serviceName, envName, method, path);
    await this.redis.setex(key, ENDPOINT_CACHE_TTL_SECONDS, endpointId);
  }

  /**
   * Get both service and endpoint IDs from cache
   */
  async getIds(
    orgId: string,
    serviceName: string,
    envName: string,
    method: string,
    path: string
  ): Promise<{ serviceId: string; endpointId: string } | null> {
    const [serviceId, endpointId] = await Promise.all([
      this.getServiceId(orgId, serviceName),
      this.getEndpointId(orgId, serviceName, envName, method, path),
    ]);

    if (serviceId && endpointId) {
      return { serviceId, endpointId };
    }

    return null;
  }

  /**
   * Set both service and endpoint IDs in cache
   */
  async setIds(
    orgId: string,
    serviceName: string,
    envName: string,
    method: string,
    path: string,
    serviceId: string,
    endpointId: string
  ): Promise<void> {
    await Promise.all([
      this.setServiceId(orgId, serviceName, serviceId),
      this.setEndpointId(orgId, serviceName, envName, method, path, endpointId),
    ]);
  }

  /**
   * Invalidate cache for a specific service (e.g., after service deletion)
   */
  async invalidateService(orgId: string, serviceName: string): Promise<void> {
    const pattern = `cache:*:${orgId}:${serviceName}:*`;
    const stream = this.redis.scanStream({ match: pattern, count: 100 });

    return new Promise((resolve, reject) => {
      const keys: string[] = [];
      stream.on('data', (batch: string[]) => {
        keys.push(...batch);
      });
      stream.on('end', async () => {
        if (keys.length > 0) {
          await this.redis.del(...keys);
          logger.info({ orgId, serviceName, count: keys.length }, 'Invalidated service cache');
        }
        resolve();
      });
      stream.on('error', reject);
    });
  }

  /**
   * Clear all cache entries (use sparingly, mainly for testing)
   */
  async clear(): Promise<void> {
    const pattern = 'cache:*';
    const stream = this.redis.scanStream({ match: pattern, count: 100 });

    return new Promise((resolve, reject) => {
      const keys: string[] = [];
      stream.on('data', (batch: string[]) => {
        keys.push(...batch);
      });
      stream.on('end', async () => {
        if (keys.length > 0) {
          await this.redis.del(...keys);
          logger.info({ count: keys.length }, 'Cleared all cache entries');
        }
        resolve();
      });
      stream.on('error', reject);
    });
  }
}
