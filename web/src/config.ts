/**
 * Configuration for the web app, read from the environment.
 *
 * In production Doppler supplies these (synced into Vercel); locally,
 * `doppler run -- pnpm dev` injects them, and plain `pnpm dev` falls back to the
 * defaults below so the app still runs with no secrets. Nothing here is a
 * secret: the database URL and the development token are overridable, and the
 * dev token exists only to make the walking skeleton requestable by hand.
 */

/** Where the local SQLite file lives when no database URL is configured. */
export const DEFAULT_DATABASE_URL = 'file:.data/paperboy.db';

/** The device token seeded for local development when none is configured. */
export const DEFAULT_DEV_TOKEN = 'paperboy-dev-token';

export interface AppConfig {
  /** A libSQL URL: `file:` locally, `libsql://…` for Turso. */
  readonly databaseUrl: string;
  /** The Turso auth token, when the URL is remote. */
  readonly databaseAuthToken?: string;
  /** The development device token seeded on startup. */
  readonly devToken: string;
}

/** Reads the app's configuration, defaulting everything so dev needs no setup. */
export function appConfig(
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  return {
    databaseUrl:
      env.TURSO_DATABASE_URL ?? env.PAPERBOY_DATABASE_URL ?? DEFAULT_DATABASE_URL,
    databaseAuthToken: env.TURSO_AUTH_TOKEN,
    devToken: env.PAPERBOY_DEV_TOKEN ?? DEFAULT_DEV_TOKEN,
  };
}
