import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/apps/frontend/portfolio-site',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'portfolio-site',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    passWithNoTests: true,
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../coverage/apps/frontend/portfolio-site',
      provider: 'v8' as const,
    },
  },
}));
