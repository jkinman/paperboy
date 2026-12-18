/**
 * The Claude Code source (web/SPEC.md → v1 sources and widgets → AI gauges,
 * → Gauges; ticket #25, reporter/SPEC.md → Sources).
 *
 * Claude Code's plan limits only exist on the machine running it, so this
 * source is **push-fed**: the reporter forwards Claude Code's status-line JSON,
 * which carries the weekly (`seven_day`) and 5-hour (`five_hour`) windows as a
 * used percentage and a reset instant. The server stores each machine's last
 * push and *adds them together* per source, then maps the combined usage onto
 * two {@link AllowanceReading}s — one `week`, one `5h` — so the gauge widget
 * shows them with no Claude-specific code.
 *
 * Everything here is pure: a zod schema for one machine's body, a combiner over
 * the machines' latest pushes and a mapper onto the gauge model.
 */

import { z } from 'zod';

import type { AllowanceReading, Reading } from '../gauges';
import type { IngestPushSample, SourceDefinition } from './registry';

/** The source's id, as the route, the registry and the widget data key it. */
export const CLAUDE_CODE_SOURCE_ID = 'claude-code';

/** The provider the gauges are filed under, e.g. `anthropic.week`. */
export const CLAUDE_CODE_PROVIDER = 'anthropic';

/** One rate-limit window, as Claude Code reports it. */
const windowSchema = z.object({
  /** How much of the window is used, percent. */
  used_percentage: z.number().min(0),
  /** When the window refills, an ISO 8601 instant. */
  resets_at: z
    .string()
    .min(1)
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: 'resets_at must be a date',
    }),
});

/** One machine's push: either window may be missing, but not both. */
export const claudeCodePushSchema = z
  .object({
    seven_day: windowSchema.optional(),
    five_hour: windowSchema.optional(),
  })
  .refine((body) => body.seven_day !== undefined || body.five_hour !== undefined, {
    message: 'a push needs seven_day, five_hour or both',
  });

/** One rate-limit window as stored. */
export type ClaudeCodeWindow = z.infer<typeof windowSchema>;

/** The combined usage of every machine: the stored source value. */
export interface ClaudeCodeUsage {
  readonly seven_day?: ClaudeCodeWindow;
  readonly five_hour?: ClaudeCodeWindow;
}

/** How each window maps onto the gauge model. */
const WINDOWS = [
  { key: 'seven_day', window: 'week', label: 'Weekly' },
  { key: 'five_hour', window: '5h', label: '5-hour' },
] as const;

/**
 * Combines every machine's latest push into one value: the used percentages add
 * up, and each window's reset comes from whichever machine pushed most recently
 * while carrying it, so the freshest information wins.
 */
export function combineClaudeCode(
  samples: readonly IngestPushSample[],
): ClaudeCodeUsage {
  const combined: {
    seven_day?: ClaudeCodeWindow;
    five_hour?: ClaudeCodeWindow;
  } = {};

  for (const { key } of WINDOWS) {
    const contributors: { readonly window: ClaudeCodeWindow; readonly at: number }[] =
      [];
    for (const sample of samples) {
      const window = (sample.value as ClaudeCodeUsage | null)?.[key];
      if (window !== undefined) {
        contributors.push({ window, at: sample.at.getTime() });
      }
    }
    if (contributors.length === 0) {
      continue;
    }
    const used = contributors.reduce(
      (sum, contributor) => sum + contributor.window.used_percentage,
      0,
    );
    const freshest = contributors.reduce((latest, candidate) =>
      candidate.at > latest.at ? candidate : latest,
    );
    combined[key] = { used_percentage: used, resets_at: freshest.window.resets_at };
  }

  return combined;
}

/**
 * The gauges a combined value describes: an allowance per window, in percent of
 * a hundred, so the model reports what is left rather than what is used.
 */
export function claudeCodeReadings(
  value: unknown,
  at: Date,
): readonly Reading[] {
  const usage = value as ClaudeCodeUsage;
  const readings: Reading[] = [];
  for (const { key, window, label } of WINDOWS) {
    const reported = usage[key];
    if (reported === undefined) {
      continue;
    }
    const reading: AllowanceReading = {
      kind: 'allowance',
      provider: CLAUDE_CODE_PROVIDER,
      window,
      label,
      at,
      limit: 100,
      used: reported.used_percentage,
      resetsAt: new Date(reported.resets_at),
    };
    readings.push(reading);
  }
  return readings;
}

/** The one place the Claude Code source is described. */
export const claudeCodeSource: SourceDefinition = {
  id: CLAUDE_CODE_SOURCE_ID,
  ingest: {
    schema: claudeCodePushSchema,
    combine: combineClaudeCode,
    readings: claudeCodeReadings,
  },
};
