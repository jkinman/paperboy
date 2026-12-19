/**
 * The sources the running server is configured with (web/SPEC.md → Modules →
 * Source registry).
 *
 * This is the one place a source is registered. Each is added by the ticket that
 * builds it — the weather source (#20), the calendar (#21), the provider gauges
 * (#23, #24) — together with its fetcher in `api/runtime.ts`. A source with no
 * interval is push-fed (`ingest`) and the cron leaves it alone; a fetched source
 * with a `readings` hook also feeds the gauge model (see `registry.ts`).
 */

import { calendarSource } from '../calendar';
import { claudeCodeSource } from './claude-code';
import { grokSource } from './grok';
import { grokBotSource } from './grokbot';
import { openRouterActivitySource } from './openrouter-activity';
import { openRouterSpendSource } from './openrouter-spend';
import { createSourceRegistry } from './registry';
import { openRouterSource } from './openrouter';
import { weatherSource } from './weather';

/** The registry the app runs with. */
export const appSources = createSourceRegistry([
  weatherSource,
  calendarSource,
  claudeCodeSource,
  openRouterSource,
  openRouterActivitySource,
  openRouterSpendSource,
  grokSource,
  grokBotSource,
]);
