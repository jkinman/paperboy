import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Next.js forces `jsx: "preserve"` in web/tsconfig.json for its own compiler;
  // tests must still compile TSX themselves, so pin the JSX transform here.
  oxc: {
    jsx: { runtime: 'automatic', importSource: 'react' },
  },
  test: {
    environment: 'node',
    include: ['{protocol,web,reporter}/test/**/*.test.{ts,tsx}'],
    // Deterministic by default: tests inject clocks and fake fetchers, never the network.
  },
});
