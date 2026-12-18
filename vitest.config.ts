import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Mirror web/tsconfig.json's `@/*` → `web/src/*` so a test can import an
    // app component whose UI imports use the alias.
    alias: {
      '@': fileURLToPath(new URL('./web/src', import.meta.url)),
    },
  },
  // Next.js forces `jsx: "preserve"` in web/tsconfig.json for its own compiler;
  // tests must still compile TSX themselves, so pin the JSX transform here.
  oxc: {
    jsx: { runtime: 'automatic', importSource: 'react' },
  },
  test: {
    environment: 'node',
    include: ['{protocol,web,reporter}/test/**/*.test.{ts,tsx}'],
    // Warm the renderer once per file so a cold worker's first Satori render
    // does not run against a test's timeout, and give the render-heavy fixture
    // and golden-frame files room on a loaded CI box.
    setupFiles: ['./web/test/setup-rendering.ts'],
    testTimeout: 15_000,
    // Deterministic by default: tests inject clocks and fake fetchers, never the network.
  },
});
