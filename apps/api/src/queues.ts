import { Queue } from 'bullmq';
import { createRedisConnection } from './redis.js';

export const contractAnalysisQueue = new Queue('contract-analysis', {
  connection: createRedisConnection() as any,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 1000,
    },
    removeOnComplete: { count: 1000 },
    removeOnFail: { count: 5000 },
  },
});

export const alertFanoutQueue = new Queue('alert-fanout', {
  connection: createRedisConnection() as any,
  defaultJobOptions: {
    attempts: 5,
    backoff: {
      type: 'exponential',
      delay: 2000,
    },
    removeOnComplete: { count: 1000 },
    removeOnFail: { count: 5000 },
  },
});
