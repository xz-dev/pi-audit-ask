import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: {
    '@juicesharp/rpiv-test-utils': fileURLToPath(new URL('./.test-fixtures/rpiv-test-utils/index.ts', import.meta.url)),
  } },
  test: {
    exclude: ['**/node_modules/**', '**/.*/**'],
    setupFiles: ['./.test-fixtures/setup.mjs'],
    maxWorkers: 4,
    unstubGlobals: true, clearMocks: true, restoreMocks: true,
  },
});
