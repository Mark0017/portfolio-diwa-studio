import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/apps/frontend/embed',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'embed',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    passWithNoTests: true,
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../coverage/apps/frontend/embed',
      provider: 'v8' as const,
    },
  },
}));
