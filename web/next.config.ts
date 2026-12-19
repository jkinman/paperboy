import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Keep the native modules out of the bundler: resvg's addon and libSQL.
  serverExternalPackages: ['@resvg/resvg-js', '@libsql/client', 'libsql'],
  // Read from disk at runtime, so trace them into every serverless function:
  // Drizzle reads the SQL migrations and their journal (production migrates
  // Turso), and the frame renderer reads the bundled Inter fonts via a
  // computed `new URL`, which the tracer cannot discover on its own.
  outputFileTracingIncludes: {
    '/*': ['./drizzle/**/*', './src/rendering/fonts/*.ttf'],
  },
  // Don't generate Next's own AGENTS.md into the repo.
  agentRules: false,
};

export default nextConfig;
