/**
 * Configuration for the web app, read from the environment.
 *
 * In production Doppler supplies these (synced into Vercel); locally,
 * `doppler run -- pnpm dev` injects them, and plain `pnpm dev` falls back to the
 * defaults below so the app still runs with no secrets. Nothing here is a
 * secret: the database URL is overridable, and devices now arrive through
 * pairing (#5) rather than a seeded development token.
 */

/** Where the local SQLite file lives when no database URL is configured. */
export const DEFAULT_DATABASE_URL = 'file:.data/paperboy.db';

export interface AppConfig {
  /** A libSQL URL: `file:` locally, `libsql://…` for Turso. */
  readonly databaseUrl: string;
  /** The Turso auth token, when the URL is remote. */
  readonly databaseAuthToken?: string;
  /** The Vercel cron secret the source cron route must be called with. */
  readonly cronSecret?: string;
}

/** Reads the app's configuration, defaulting everything so dev needs no setup. */
export function appConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    databaseUrl:
      env.TURSO_DATABASE_URL ?? env.PAPERBOY_DATABASE_URL ?? DEFAULT_DATABASE_URL,
    databaseAuthToken: env.TURSO_AUTH_TOKEN,
    cronSecret: env.CRON_SECRET,
  };
}
