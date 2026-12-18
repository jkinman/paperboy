import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['{protocol,web,reporter}/test/**/*.test.{ts,tsx}'],
    // Deterministic by default: tests inject clocks and fake fetchers, never the network.
  },
});
