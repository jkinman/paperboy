import { appConfig } from '../config';
import {
  CALENDAR_SOURCE_ID,
  createCalendarFetcher,
  listCalendarLinks,
} from '../calendar';
import { createTodoFetcher, TODO_SOURCE_ID } from '../todo';
import { listTodoUrls } from '../todo/urls';
import { createFileDb } from '../db/client';
import { migrateDb } from '../db/migrate';
import { storedFrameInputsProvider } from '../frame/inputs';
import { appSources } from '../sources/definitions';
import {
  createOpenRouterActivityFetcher,
  OPENROUTER_ACTIVITY_SOURCE_ID,
} from '../sources/openrouter-activity';
import { createGrokFetcher, GROK_SOURCE_ID } from '../sources/grok';
import { createGrokBotFetcher, GROKBOT_SOURCE_ID } from '../sources/grokbot';
import { createOpenRouterFetcher } from '../sources/openrouter';
import {
  createOpenRouterSpendFetcher,
  OPENROUTER_SPEND_SOURCE_ID,
} from '../sources/openrouter-spend';
import {
  CLAUDE_CODE_SOURCE_ID,
  createClaudeCodeFetcher,
} from '../sources/claude-code';
import { weatherFetcher } from '../sources/weather';
import { systemClock } from '../time/clock';
import type { ApiDeps } from './deps';

const injected = new WeakMap<Request, ApiDeps>();

export function injectApiDeps(request: Request, deps: ApiDeps): Request {
  injected.set(request, deps);
  return request;
}

export function resolveApiDeps(request: Request): Promise<ApiDeps> {
  const overridden = injected.get(request);
  return overridden === undefined ? runtimeDeps() : Promise.resolve(overridden);
}

let runtime: Promise<ApiDeps> | undefined;

export function runtimeDeps(): Promise<ApiDeps> {
  runtime ??= createRuntimeDeps();
  return runtime;
}

async function createRuntimeDeps(): Promise<ApiDeps> {
  const config = appConfig();
  const db = createFileDb(config.databaseUrl, {
    authToken: config.databaseAuthToken,
  });
  await migrateDb(db);

  return {
    db,
    clock: systemClock,
    sources: appSources,
    fetchers: {
      weather: weatherFetcher,
      [CALENDAR_SOURCE_ID]: createCalendarFetcher({
        urls: config.icsUrls,
        loadLinks: () => listCalendarLinks(db),
      }),
      [TODO_SOURCE_ID]: createTodoFetcher({
        apiKey: config.openRouterApiKey,
        loadUrls: () => listTodoUrls(db),
      }),
      openrouter: createOpenRouterFetcher({ apiKey: config.openRouterApiKey }),
      [CLAUDE_CODE_SOURCE_ID]: createClaudeCodeFetcher({
        token: config.claudeCodeOAuthToken,
      }),
      [OPENROUTER_ACTIVITY_SOURCE_ID]: createOpenRouterActivityFetcher({
        managementKey: config.openRouterManagementKey,
      }),
      [OPENROUTER_SPEND_SOURCE_ID]: createOpenRouterSpendFetcher({
        managementKey: config.openRouterManagementKey,
      }),
      [GROK_SOURCE_ID]: createGrokFetcher({
        managementKeys: config.xaiManagementKeys,
      }),
      [GROKBOT_SOURCE_ID]: createGrokBotFetcher({
        url: config.grokBotSupabaseUrl,
        key: config.grokBotSupabaseKey,
      }),
    },
    frameInputs: storedFrameInputsProvider(db),
    cronSecret: config.cronSecret,
    firmwareRelease: config.firmwareRelease,
  };
}
