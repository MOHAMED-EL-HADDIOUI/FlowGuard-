import pg from 'pg';
import { config } from './config.js';

const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: config.DATABASE_POOL_MAX,
  min: config.DATABASE_POOL_MIN,
  idleTimeoutMillis: config.DATABASE_POOL_IDLE_TIMEOUT_MS,
  connectionTimeoutMillis: config.DATABASE_POOL_CONNECTION_TIMEOUT_MS,
});

pool.on('error', (err) => {
  console.error('Unexpected DB pool error:', err);
  // In production, this should trigger an alert
});

pool.on('connect', () => {
  console.log('Database connection established');
});

pool.on('remove', () => {
  console.log('Database connection removed from pool');
});

// Log pool stats periodically in development
if (config.NODE_ENV === 'development') {
  setInterval(() => {
    console.log('DB Pool Stats:', {
      total: pool.totalCount,
      idle: pool.idleCount,
      waiting: pool.waitingCount,
    });
  }, 60000); // Every minute
}

export { pool };
