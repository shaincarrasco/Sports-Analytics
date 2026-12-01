import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { testTimeout: 120_000, include: ['packages/*/test/**/*.test.ts', 'apps/web/test/**/*.test.ts'] } });
