/**
 * The sources the running server is configured with (web/SPEC.md → Modules →
 * Source registry).
 *
 * This is the one place a source is registered. Each is added by the ticket that
 * builds it — the calendar (#21), the weather source (#20), the provider gauges
 * (#23) — together with its fetcher in `api/runtime.ts`. The calendar is
 * registered here; the rest arrive with their tickets. A source with no interval
 * is push-fed and the cron leaves it alone.
 */

import { calendarSource } from '../calendar';
import { createSourceRegistry } from './registry';

/** The registry the app runs with. */
export const appSources = createSourceRegistry([calendarSource]);
