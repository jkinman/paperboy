/**
 * The sources the running server is configured with (web/SPEC.md → Modules →
 * Source registry).
 *
 * This is the one place a source is registered. Each is added by the ticket that
 * builds it — the weather source (#20), the calendar (#21), the provider gauges
 * (#23) — together with its fetcher in `api/runtime.ts`. Until then the registry
 * is empty and the Sources page says so; a source with no interval is push-fed
 * and the cron leaves it alone.
 */

import { createSourceRegistry } from './registry';

/** The registry the app runs with. */
export const appSources = createSourceRegistry([]);
