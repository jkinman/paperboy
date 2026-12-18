import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Keep the native modules out of the bundler: resvg's addon and libSQL.
  serverExternalPackages: ['@resvg/resvg-js', '@libsql/client', 'libsql'],
  // Don't generate Next's own AGENTS.md into the repo.
  agentRules: false,
};

export default nextConfig;
