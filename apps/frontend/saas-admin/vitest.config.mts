import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/apps/frontend/saas-admin',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'saas-admin',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    passWithNoTests: true,
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../coverage/apps/frontend/saas-admin',
      provider: 'v8' as const,
    },
  },
}));
