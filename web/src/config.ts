/**
 * Configuration for the web app, read from the environment.
 *
 * In production Doppler supplies these (synced into Vercel); locally,
 * `doppler run -- pnpm dev` injects them, and plain `pnpm dev` falls back to the
 * defaults below so the app still runs with no secrets. Nothing here is a
 * secret: the database URL is overridable, the firmware release is set when the
 * owner registers one, and devices now arrive through pairing (#5) rather than a
 * seeded development token.
 */

import { parseIcsUrls } from './calendar/urls';
import type { FirmwareRelease } from './firmware/firmware';

/** Where the local SQLite file lives when no database URL is configured. */
export const DEFAULT_DATABASE_URL = 'file:.data/paperboy.db';

export interface AppConfig {
  /** A libSQL URL: `file:` locally, `libsql://…` for Turso. */
  readonly databaseUrl: string;
  /** The Turso auth token, when the URL is remote. */
  readonly databaseAuthToken?: string;
  /** The Vercel cron secret the source cron route must be called with. */
  readonly cronSecret?: string;
  /** The OpenRouter API key the balance source fetches with (Doppler). */
  readonly openRouterApiKey?: string;
  /** The OpenRouter management key the per-model activity source needs (Doppler). */
  readonly openRouterManagementKey?: string;
  readonly xaiManagementKeys: readonly string[];
  readonly grokBotSupabaseUrl?: string;
  readonly grokBotSupabaseKey?: string;
  /** The `claude setup-token` token the Claude usage source probes with (Doppler). */
  readonly claudeCodeOAuthToken?: string;
  /** The private ICS URLs the calendar source reads and merges. */
  readonly icsUrls: readonly string[];
  /** The firmware release the owner has registered, or null when there is none. */
  readonly firmwareRelease: FirmwareRelease | null;
}

/** Reads the app's configuration, defaulting everything so dev needs no setup. */
export function appConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    databaseUrl:
      env.TURSO_DATABASE_URL ?? env.PAPERBOY_DATABASE_URL ?? DEFAULT_DATABASE_URL,
    databaseAuthToken: env.TURSO_AUTH_TOKEN,
    cronSecret: env.CRON_SECRET,
    openRouterApiKey: env.OPENROUTER_API_KEY,
    openRouterManagementKey: env.OPENROUTER_MANAGEMENT_KEY,
    xaiManagementKeys: (env.XAI_MANAGEMENT_KEY ?? '')
      .split(/[\s,]+/)
      .filter((key) => key !== ''),
    grokBotSupabaseUrl: env.GROKBOT_SUPABASE_URL,
    grokBotSupabaseKey: env.GROKBOT_SUPABASE_KEY,
    claudeCodeOAuthToken: env.CLAUDE_CODE_OAUTH_TOKEN,
    icsUrls: parseIcsUrls(env.PAPERBOY_ICS_URLS),
    firmwareRelease: firmwareReleaseFromEnv(env),
  };
}

/**
 * The registered firmware release (ADR 0009), from the three variables the owner
 * sets in Doppler for a release. All three must be present; with any missing —
 * the local default — the server has no release to offer and answers `204`.
 */
function firmwareReleaseFromEnv(env: NodeJS.ProcessEnv): FirmwareRelease | null {
  const version = nonEmpty(env.PAPERBOY_FIRMWARE_VERSION);
  const sha256 = nonEmpty(env.PAPERBOY_FIRMWARE_SHA256);
  const url = nonEmpty(env.PAPERBOY_FIRMWARE_URL);
  if (version === null || sha256 === null || url === null) {
    return null;
  }
  return { version, sha256, url };
}

function nonEmpty(value: string | undefined): string | null {
  return value === undefined || value === '' ? null : value;
}
