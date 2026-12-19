/**
 * The Claude plan-usage source (web/SPEC.md → v1 sources and widgets → AI
 * gauges).
 *
 * The server probes the Messages API with a `claude setup-token` token and reads
 * the account's usage from the `anthropic-ratelimit-unified-*` response headers.
 * The headers below are recorded from a real probe (2026-12-19), so the tests
 * run offline: the fetcher's `fetch` is injected and the cron runs through the
 * API harness.
 */

import { afterEach, describe, expect, it } from 'vitest';

import {
  CLAUDE_CODE_SOURCE_ID,
  CLAUDE_MESSAGES_URL,
  claudeCodeSource,
  createClaudeCodeFetcher,
  parseClaudeUsageHeaders,
} from '../src/sources/claude-code';
import { DEFAULT_SETTINGS } from '../src/settings/settings';
import { createApiHarness, type ApiHarness } from './api-harness';

const AT = new Date('2026-12-19T02:30:00.000Z');

const open: ApiHarness[] = [];

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

/** The usage headers of a recorded probe: 2% of the 5-hour, 27% of the week. */
const RECORDED_HEADERS = {
  'anthropic-ratelimit-unified-status': 'allowed',
  'anthropic-ratelimit-unified-5h-status': 'allowed',
  'anthropic-ratelimit-unified-5h-utilization': '0.02',
  'anthropic-ratelimit-unified-5h-reset': '1797663600',
  'anthropic-ratelimit-unified-7d-status': 'allowed',
  'anthropic-ratelimit-unified-7d-utilization': '0.27',
  'anthropic-ratelimit-unified-7d-reset': '1797858000',
};

function probeResponse(
  status = 200,
  headers: Record<string, string> = RECORDED_HEADERS,
): Response {
  return new Response('{}', {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const context = { settings: DEFAULT_SETTINGS, now: AT };

describe('reading Claude usage from response headers', () => {
  it('turns utilization fractions and Unix resets into percentages and instants', () => {
    expect(parseClaudeUsageHeaders(new Headers(RECORDED_HEADERS))).toEqual({
      five_hour: { used_percentage: 2, resets_at: '2026-12-19T07:00:00.000Z' },
      seven_day: { used_percentage: 27, resets_at: '2026-12-21T13:00:00.000Z' },
    });
  });

  it('keeps the window it can read and drops the one it cannot', () => {
    const usage = parseClaudeUsageHeaders(
      new Headers({
        'anthropic-ratelimit-unified-7d-utilization': '0.5',
        'anthropic-ratelimit-unified-7d-reset': '1797858000',
        'anthropic-ratelimit-unified-5h-utilization': 'soon',
      }),
    );
    expect(usage.seven_day?.used_percentage).toBe(50);
    expect(usage.five_hour).toBeUndefined();
  });

  it('refuses a response with no usage headers', () => {
    expect(() => parseClaudeUsageHeaders(new Headers())).toThrow(/no usage headers/);
  });
});

describe('the Claude fetcher', () => {
  it('names the Doppler credential it needs and refreshes every 5 minutes', () => {
    expect(claudeCodeSource.id).toBe(CLAUDE_CODE_SOURCE_ID);
    expect(claudeCodeSource.intervalMs).toBe(5 * 60_000);
    expect(claudeCodeSource.credentials).toEqual(['CLAUDE_CODE_OAUTH_TOKEN']);
  });

  it('sends a 1-token probe with the token as a bearer', async () => {
    const requests: { url: string; init: RequestInit | undefined }[] = [];
    const fetcher = createClaudeCodeFetcher({
      token: 'sk-ant-oat01-test',
      fetchImpl: async (url, init) => {
        requests.push({ url: String(url), init });
        return probeResponse();
      },
    });

    await fetcher(context);

    expect(requests).toHaveLength(1);
    const [{ url, init }] = requests as [(typeof requests)[number]];
    expect(url).toBe(CLAUDE_MESSAGES_URL);
    expect(init?.method).toBe('POST');
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBe('Bearer sk-ant-oat01-test');
    expect(headers.get('anthropic-beta')).toBe('oauth-2025-04-20');
    const body = JSON.parse(String(init?.body)) as { max_tokens: number; system: string };
    expect(body.max_tokens).toBe(1);
    expect(body.system).toMatch(/Claude Code/);
  });

  it('reads a used-up plan from a 429, which still carries the headers', async () => {
    const fetcher = createClaudeCodeFetcher({
      token: 'sk-ant-oat01-test',
      fetchImpl: async () =>
        probeResponse(429, {
          ...RECORDED_HEADERS,
          'anthropic-ratelimit-unified-5h-utilization': '1.0',
        }),
    });

    expect((await fetcher(context)).five_hour?.used_percentage).toBe(100);
  });

  it('says how to fix a missing or refused token', async () => {
    await expect(createClaudeCodeFetcher({})(context)).rejects.toThrow(
      /set CLAUDE_CODE_OAUTH_TOKEN in Doppler/,
    );
    const refused = createClaudeCodeFetcher({
      token: 'expired',
      fetchImpl: async () => probeResponse(401, {}),
    });
    await expect(refused(context)).rejects.toThrow(/claude setup-token/);
  });
});

describe('the Claude source through the server', () => {
  it('records weekly and 5-hour gauges on the cron tick, and the device gets a new frame', async () => {
    const api = await createApiHarness({ now: AT, sources: [claudeCodeSource] });
    open.push(api);
    api.fetchers.set(
      CLAUDE_CODE_SOURCE_ID,
      createClaudeCodeFetcher({
        token: 'sk-ant-oat01-test',
        fetchImpl: async () => probeResponse(),
      }),
    );

    const first = await api.device().getFrame();
    expect(first.status).toBe(200);

    const run = await api.runCron();
    expect(run.body?.results).toEqual([{ id: CLAUDE_CODE_SOURCE_ID, status: 'fetched' }]);

    const gauges = await api.gauges.read();
    expect(gauges.map((gauge) => gauge.id)).toEqual(['anthropic.5h', 'anthropic.week']);
    const week = gauges.find((gauge) => gauge.id === 'anthropic.week')!;
    expect(week.label).toBe('Weekly');
    expect(week.capacity).toBe(100);
    // The gauge shows what is left, never what is used.
    expect(week.remaining).toBe(73);
    expect(week.resetsAt?.toISOString()).toBe('2026-12-21T13:00:00.000Z');
    const short = gauges.find((gauge) => gauge.id === 'anthropic.5h')!;
    expect(short.remaining).toBe(98);

    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });
    expect(second.status).toBe(200);
    expect(second.etag).not.toBe(first.etag);
  });

  it('shows a refused token on the Sources page instead of a reading', async () => {
    const api = await createApiHarness({ now: AT, sources: [claudeCodeSource] });
    open.push(api);
    api.fetchers.set(
      CLAUDE_CODE_SOURCE_ID,
      createClaudeCodeFetcher({
        token: 'expired',
        fetchImpl: async () => probeResponse(401, {}),
      }),
    );

    await api.runCron();

    const [status] = await api.sourceStatuses();
    expect(status?.lastError).toMatch(/claude setup-token/);
    expect(await api.gauges.read()).toEqual([]);
  });
});
