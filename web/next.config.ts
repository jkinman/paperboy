import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['@resvg/resvg-js', '@libsql/client', 'libsql'],
  outputFileTracingIncludes: {
    '/*': ['./drizzle/**/*', './src/rendering/fonts/*.ttf'],
  },
  agentRules: false,
};

export default nextConfig;
