import { z } from 'zod';

const envSchema = z.object({
  // Node Environment
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.string().transform(Number).default('3001'),
  HOST: z.string().default('0.0.0.0'),

  // Infrastructure
  DATABASE_URL: z.string().url(),
  DATABASE_POOL_MAX: z.string().transform(Number).default('20'),
  DATABASE_POOL_MIN: z.string().transform(Number).default('2'),
  DATABASE_POOL_IDLE_TIMEOUT_MS: z.string().transform(Number).default('30000'),
  DATABASE_POOL_CONNECTION_TIMEOUT_MS: z.string().transform(Number).default('2000'),
  REDIS_URL: z.string().url(),

  // Security
  CLERK_SECRET_KEY: z.string().min(1),
  ALLOWED_ORIGINS: z.string().optional().transform(s => s?.split(',') ?? ['http://localhost:3000']),
  WEBHOOK_SECRET: z.string().min(32).refine(
    (val) => {
      // In production, reject the default development secret
      if (process.env.NODE_ENV === 'production' && val === 'flowguard_local_development_secret_32_chars') {
        return false;
      }
      return true;
    },
    { message: 'WEBHOOK_SECRET must be explicitly set in production (cannot use default)' }
  ).default('flowguard_local_development_secret_32_chars'),

  // AI Integration
  GEMINI_API_KEY: z.string().optional(),

  // Observability
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
  SERVICE_NAME: z.string().default('flowguard-api'),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(): Config {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    console.error('❌ Invalid environment configuration:');
    console.error(JSON.stringify(result.error.format(), null, 2));
    process.exit(1);
  }

  return result.data;
}

export const config = loadConfig();
