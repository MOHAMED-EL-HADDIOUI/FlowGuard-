// Set environment variables before any modules are imported
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.REDIS_URL = 'redis://localhost:6379';
process.env.EMAIL_PROVIDER = 'mock';
process.env.EMAIL_FROM = 'test@flowguard.dev';
process.env.DASHBOARD_URL = 'https://test.flowguard.dev';
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
