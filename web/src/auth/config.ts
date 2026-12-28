import type { NextAuthConfig } from 'next-auth';
import GitHub from 'next-auth/providers/github';

import { isAllowedOwner, ownerLogins } from './owner';

export function createAuthConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): NextAuthConfig {
  return {
    providers: [
      GitHub({
        clientId: env.AUTH_GITHUB_ID,
        clientSecret: env.AUTH_GITHUB_SECRET,
      }),
    ],
    secret: env.AUTH_SECRET ?? developmentSecret(env),
    trustHost: true,
    callbacks: {
      signIn({ profile }) {
        const login =
          typeof profile?.login === 'string' ? profile.login : null;
        return isAllowedOwner({ login }, ownerLogins(env));
      },
      redirect({ url, baseUrl }) {
        if (url === '/' || url === baseUrl || url === `${baseUrl}/`) {
          return `${baseUrl}/dashboard`;
        }
        if (url.startsWith('/')) {
          return `${baseUrl}${url}`;
        }
        return new URL(url).origin === baseUrl ? url : baseUrl;
      },
    },
  };
}

function developmentSecret(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  return env.NODE_ENV === 'production'
    ? undefined
    : 'paperboy-development-secret-not-for-production';
}
