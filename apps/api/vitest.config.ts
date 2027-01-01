import { defineConfig } from 'vitest/config';

// Supply isolated test-only defaults before the test setup imports the API config.
// CI services bind PostgreSQL and Redis on localhost in the API test job.
process.env.NODE_ENV ??= 'test';
process.env.DATABASE_URL ??=
  process.env.TEST_DATABASE_URL ?? 'postgresql://flowguard:flowguard@127.0.0.1:5432/flowguard_test';
process.env.REDIS_URL ??=
  process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379/1';
process.env.CLERK_SECRET_KEY ??= 'sk_test_flowguard_local_only';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'dist/',
        'tests/',
        '**/*.test.ts',
        '**/*.spec.ts',
      ],
    },
    testTimeout: 10000,
    hookTimeout: 10000,
  },
});
