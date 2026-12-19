import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./web/src', import.meta.url)),
    },
  },
  oxc: {
    jsx: { runtime: 'automatic', importSource: 'react' },
  },
  test: {
    environment: 'node',
    include: ['{protocol,web,reporter}/test/**/*.test.{ts,tsx}'],
    setupFiles: ['./web/test/setup-rendering.ts'],
    testTimeout: 15_000,
  },
});
