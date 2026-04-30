import { z } from 'zod';

const envSchema = z.object({
  // Node Environment
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),

  // Infrastructure
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  // Email Configuration
  EMAIL_PROVIDER: z.enum(['ses', 'sendgrid', 'mock']).default('mock'),
  EMAIL_FROM: z.string().email().default('alerts@flowguard.dev'),

  // AWS SES Configuration
  AWS_REGION: z.string().optional(),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),

  // SendGrid Configuration
  SENDGRID_API_KEY: z.string().optional(),

  // Dashboard URL for email links
  DASHBOARD_URL: z.string().url().default('https://app.flowguard.dev'),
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
