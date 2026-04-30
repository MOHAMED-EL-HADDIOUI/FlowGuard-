// Set environment variables before any modules are imported
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://flowguard:flowguard@localhost:5432/flowguard_test';
process.env.REDIS_URL = process.env.TEST_REDIS_URL || 'redis://localhost:6379/1';
process.env.CLERK_SECRET_KEY = process.env.TEST_CLERK_SECRET_KEY || 'test_clerk_secret_key_for_testing_only';
process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_mock';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.WEBHOOK_SECRET = 'test_webhook_secret_32_chars_min';
process.env.LOG_LEVEL = 'silent';
