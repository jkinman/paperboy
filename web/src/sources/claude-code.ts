/**
 * The Claude Code source (web/SPEC.md → v1 sources and widgets → AI gauges,
 * → Gauges).
 *
 * Claude plan limits (the 5-hour and weekly windows) belong to the **account**,
 * and Anthropic has no public API for them. What it does have: every Messages
 * API response made with a subscription login carries the account's usage in
 * `anthropic-ratelimit-unified-*` headers. So the server sends a 1-token probe
 * to the cheapest model every few minutes and reads those headers. Usage from
 * every place the owner runs Claude (any machine, the web, the phone) shows up,
 * with nothing running on the owner's computers.
 *
 * The probe authenticates with a long-lived token from `claude setup-token`,
 * stored in Doppler as {@link CLAUDE_CODE_OAUTH_TOKEN}. That token can only
 * call models (it lacks the `user:profile` scope the usage endpoint needs),
 * and Anthropic only accepts it with Claude Code's system prompt.
 *
 * The headers are undocumented, so the parse is defensive: a response with
 * neither window is an error the Sources page shows. A 429 (the plan is used
 * up) still carries the headers, so it reads as 100% rather than failing.
 *
 * The fetch is injected ({@link createClaudeCodeFetcher}) and the parse is a
 * pure function of the headers, so tests run with no network.
 */

import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { AllowanceReading, Reading } from '../gauges';
import type { SourceDefinition } from './registry';

/** The source's id, as the registry, the fetcher record and widget data key it. */
export const CLAUDE_CODE_SOURCE_ID = 'claude-code';

/** The provider the gauges are filed under, e.g. `anthropic.week`. */
export const CLAUDE_CODE_PROVIDER = 'anthropic';

/** The Doppler secret holding the `claude setup-token` token. */
export const CLAUDE_CODE_OAUTH_TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN';

/** Every five minutes: plenty for a 5-hour window, and a negligible cost. */
export const CLAUDE_CODE_INTERVAL_MS = 5 * 60_000;

/** The endpoint the probe calls. */
export const CLAUDE_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';

/** The cheapest model; the probe asks it for one token. */
export const CLAUDE_PROBE_MODEL = 'claude-haiku-5-5';

/** Anthropic refuses a subscription token without Claude Code's system prompt. */
const CLAUDE_CODE_SYSTEM_PROMPT =
  "You are Claude Code, Anthropic's official CLI for Claude.";

/** The response headers the usage is read from, per window. */
const WINDOW_HEADERS = {
  five_hour: {
    utilization: 'anthropic-ratelimit-unified-5h-utilization',
    reset: 'anthropic-ratelimit-unified-5h-reset',
  },
  seven_day: {
    utilization: 'anthropic-ratelimit-unified-7d-utilization',
    reset: 'anthropic-ratelimit-unified-7d-reset',
  },
} as const;

/** One rate-limit window as stored. */
const windowSchema = z.object({
  /** How much of the window is used, percent (0–100). */
  used_percentage: z.number().min(0),
  /** When the window refills, an ISO 8601 instant. */
  resets_at: z
    .string()
    .min(1)
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: 'resets_at must be a date',
    }),
});

/** The stored value: either window may be missing, but not both. */
export const claudeCodeUsageSchema = z
  .object({
    seven_day: windowSchema.optional(),
    five_hour: windowSchema.optional(),
  })
  .refine((body) => body.seven_day !== undefined || body.five_hour !== undefined, {
    message: 'Claude usage needs seven_day, five_hour or both',
  });

/** One rate-limit window as stored. */
export type ClaudeCodeWindow = z.infer<typeof windowSchema>;

/** The account's usage: the stored source value. */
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
 * Reads the account's usage from a probe response's headers. Utilization is a
 * fraction (`0.27`) and the reset a Unix time in seconds; a window with either
 * header missing or unreadable is left out. Throws when no window is readable,
 * since that means the response was not the one expected.
 */
export function parseClaudeUsageHeaders(headers: Headers): ClaudeCodeUsage {
  const usage: { seven_day?: ClaudeCodeWindow; five_hour?: ClaudeCodeWindow } = {};
  for (const [key, names] of Object.entries(WINDOW_HEADERS) as [
    keyof typeof WINDOW_HEADERS,
    (typeof WINDOW_HEADERS)[keyof typeof WINDOW_HEADERS],
  ][]) {
    const utilization = Number(headers.get(names.utilization) ?? Number.NaN);
    const reset = Number(headers.get(names.reset) ?? Number.NaN);
    if (!Number.isFinite(utilization) || !Number.isFinite(reset)) {
      continue;
    }
    usage[key] = {
      used_percentage: Math.max(0, Math.round(utilization * 1000) / 10),
      resets_at: new Date(reset * 1000).toISOString(),
    };
  }
  if (usage.seven_day === undefined && usage.five_hour === undefined) {
    throw new Error('Claude response carried no usage headers');
  }
  return usage;
}

/**
 * The gauges a stored value describes: an allowance per window, in percent of
 * a hundred, so the model reports what is left rather than what is used.
 */
export function claudeCodeReadings(
  value: unknown,
  at: Date,
): readonly Reading[] {
  const parsed = claudeCodeUsageSchema.safeParse(value);
  if (!parsed.success) {
    return [];
  }
  const usage: ClaudeCodeUsage = parsed.data;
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

/** A Claude Code fetcher: the `SourceFetcher` shape, typed to its value. */
export type ClaudeCodeFetcher = (
  context: SourceFetchContext,
) => Promise<ClaudeCodeUsage>;

/**
 * Builds the source's fetcher, with the network injected so tests can drive it
 * from recorded headers. Without a token there is nothing to fetch, so it fails
 * with a message the Sources page can show; a refused token says how to fix it.
 */
export function createClaudeCodeFetcher(
  options: {
    readonly token?: string;
    readonly fetchImpl?: typeof globalThis.fetch;
  } = {},
): ClaudeCodeFetcher {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return async ({ signal }) => {
    const token = options.token?.trim();
    if (token === undefined || token === '') {
      throw new Error(
        `Claude is not configured: set ${CLAUDE_CODE_OAUTH_TOKEN} in Doppler`,
      );
    }
    const response = await fetchImpl(CLAUDE_MESSAGES_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'anthropic-beta': 'oauth-2025-04-20',
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: CLAUDE_PROBE_MODEL,
        max_tokens: 1,
        system: CLAUDE_CODE_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: 'hi' }],
      }),
      signal,
    });
    // Drain the body so the connection is released; only the headers matter.
    await response.text().catch(() => '');
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `Claude refused the token (${response.status}): run \`claude setup-token\` and update ${CLAUDE_CODE_OAUTH_TOKEN} in Doppler`,
      );
    }
    try {
      return parseClaudeUsageHeaders(response.headers);
    } catch {
      throw new Error(`Claude responded ${response.status} with no usage headers`);
    }
  };
}

/** The Claude Code source, as the registry stores it. */
export const claudeCodeSource: SourceDefinition = {
  id: CLAUDE_CODE_SOURCE_ID,
  intervalMs: CLAUDE_CODE_INTERVAL_MS,
  credentials: [CLAUDE_CODE_OAUTH_TOKEN],
  schema: claudeCodeUsageSchema,
  readings: claudeCodeReadings,
};
