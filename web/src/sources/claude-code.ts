import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { AllowanceReading, Reading } from '../gauges';
import type { SourceDefinition } from './registry';

export const CLAUDE_CODE_SOURCE_ID = 'claude-code';

export const CLAUDE_CODE_PROVIDER = 'anthropic';

export const CLAUDE_CODE_OAUTH_TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN';

export const CLAUDE_CODE_INTERVAL_MS = 5 * 60_000;

export const CLAUDE_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';

export const CLAUDE_PROBE_MODEL = 'claude-haiku-5-5';

const CLAUDE_CODE_SYSTEM_PROMPT =
  "You are Claude Code, Anthropic's official CLI for Claude.";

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

const windowSchema = z.object({
  used_percentage: z.number().min(0),
  resets_at: z
    .string()
    .min(1)
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: 'resets_at must be a date',
    }),
});

export const claudeCodeUsageSchema = z
  .object({
    seven_day: windowSchema.optional(),
    five_hour: windowSchema.optional(),
  })
  .refine((body) => body.seven_day !== undefined || body.five_hour !== undefined, {
    message: 'Claude usage needs seven_day, five_hour or both',
  });

export type ClaudeCodeWindow = z.infer<typeof windowSchema>;

export interface ClaudeCodeUsage {
  readonly seven_day?: ClaudeCodeWindow;
  readonly five_hour?: ClaudeCodeWindow;
}

const WINDOWS = [
  { key: 'seven_day', window: 'week', label: 'Weekly' },
  { key: 'five_hour', window: '5h', label: '5-hour' },
] as const;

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

export type ClaudeCodeFetcher = (
  context: SourceFetchContext,
) => Promise<ClaudeCodeUsage>;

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

export const claudeCodeSource: SourceDefinition = {
  id: CLAUDE_CODE_SOURCE_ID,
  intervalMs: CLAUDE_CODE_INTERVAL_MS,
  credentials: [CLAUDE_CODE_OAUTH_TOKEN],
  schema: claudeCodeUsageSchema,
  readings: claudeCodeReadings,
};
