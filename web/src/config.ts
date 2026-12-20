import { parseIcsUrls } from './calendar/urls';
import type { FirmwareRelease } from './firmware/firmware';

export const DEFAULT_DATABASE_URL = 'file:.data/paperboy.db';

export interface AppConfig {

  readonly databaseUrl: string;

  readonly databaseAuthToken?: string;

  readonly cronSecret?: string;

  readonly openRouterApiKey?: string;

  readonly openRouterManagementKey?: string;
  readonly xaiManagementKeys: readonly string[];
  readonly grokBotSupabaseUrl?: string;
  readonly grokBotSupabaseKey?: string;

  readonly claudeCodeOAuthToken?: string;

  readonly icsUrls: readonly string[];

  readonly firmwareRelease: FirmwareRelease | null;
}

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
