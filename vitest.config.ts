import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/api/src/**/*.test.ts', 'labs/targets/**/*.test.mjs'],
    environment: 'node',
    pool: 'forks',
  },
});
