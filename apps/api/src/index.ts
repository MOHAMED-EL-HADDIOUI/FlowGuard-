import { otelSDK } from './otel.js';
otelSDK.start();

import { build } from './app.js';
import { config } from './config.js';

async function main() {
  const fastify = await build();

  // Graceful shutdown
  const shutdown = async () => {
    fastify.log.info('Shutting down...');
    await fastify.close();
    await cleanupResources();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  // Start
  try {
    await fastify.listen({ port: config.PORT, host: config.HOST });
    fastify.log.info(`🚀 FlowGuard API running on http://${config.HOST}:${config.PORT}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

async function cleanupResources() {
  // Cleanup database pool
  const { pool } = await import('./db.js');
  await pool.end();
  
  // Cleanup Redis
  const { redis } = await import('./redis.js');
  await redis.quit();
}

main();
