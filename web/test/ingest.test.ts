/**
 * Reporter ingest and Claude Code allowances (ticket #25; web/SPEC.md →
 * Modules → Ingest service, → Dashboard screens → Reporters, → Gauges).
 *
 * One seam: the ingest HTTP API plus the dashboard's reporter actions. A test
 * creates a reporter token the way the Reporters screen does, pushes a body the
 * way the reporter does, then observes what the owner and the device see — the
 * gauge model, the Sources sample and the frame on the next poll. Nothing
 * reaches into the database directly.
 */

import { afterEach, describe, expect, it } from 'vitest';

import {
  CLAUDE_CODE_SOURCE_ID,
  claudeCodeSource,
} from '../src/sources/claude-code';
import { createApiHarness, type ApiHarness } from './api-harness';

const open: ApiHarness[] = [];

async function harness(
  options?: Parameters<typeof createApiHarness>[0],
): Promise<ApiHarness> {
  const api = await createApiHarness(options);
  open.push(api);
  return api;
}

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

/** The server configuration every push test needs: the push-fed source. */
const claudeSources = [claudeCodeSource];

/** A Claude Code push body, as the reporter forwards the status-line JSON. */
function claudeCodePush(sevenDay = 40, fiveHour = 10) {
  return {
    seven_day: {
      used_percentage: sevenDay,
      resets_at: '2026-01-05T09:00:00.000Z',
    },
    five_hour: {
      used_percentage: fiveHour,
      resets_at: '2026-01-01T15:00:00.000Z',
    },
  };
}

describe('a reporter push', () => {
  it('accepts a good token, refuses a bad one and a malformed body', async () => {
    const api = await harness({ sources: claudeSources });
    const { token } = await api.ingest.createReporter('Work laptop');

    const accepted = await api.ingest.push(
      CLAUDE_CODE_SOURCE_ID,
      claudeCodePush(),
      { token },
    );
    expect(accepted.status).toBe(202);

    const badToken = await api.ingest.push(
      CLAUDE_CODE_SOURCE_ID,
      claudeCodePush(),
      { token: 'not-a-real-token' },
    );
    expect(badToken.status).toBe(401);

    const malformed = await api.ingest.push(
      CLAUDE_CODE_SOURCE_ID,
      { seven_day: { used_percentage: 'lots' } },
      { token },
    );
    expect(malformed.status).toBe(400);

    const badDate = await api.ingest.push(
      CLAUDE_CODE_SOURCE_ID,
      { seven_day: { used_percentage: 10, resets_at: 'whenever' } },
      { token },
    );
    expect(badDate.status).toBe(400);
  });

  it('refuses a push to a source it does not know', async () => {
    const api = await harness({ sources: claudeSources });
    const { token } = await api.ingest.createReporter('Work laptop');

    const response = await api.ingest.push('no-such-source', {}, { token });
    expect(response.status).toBe(404);
  });
});

describe('several machines', () => {
  it('adds their usage together per source', async () => {
    const api = await harness({ sources: claudeSources });
    const work = await api.ingest.createReporter('Work laptop');
    const home = await api.ingest.createReporter('Home laptop');

    await api.ingest.push(CLAUDE_CODE_SOURCE_ID, claudeCodePush(30, 20), {
      token: work.token,
    });
    await api.ingest.push(CLAUDE_CODE_SOURCE_ID, claudeCodePush(20, 5), {
      token: home.token,
    });

    const week = (await api.gauges.read()).find(
      (gauge) => gauge.id === 'anthropic.week',
    );
    const short = (await api.gauges.read()).find(
      (gauge) => gauge.id === 'anthropic.5h',
    );
    // 30 + 20 used leaves 50 of the weekly hundred; 20 + 5 leaves 75 of the 5h.
    expect(week?.remaining).toBe(50);
    expect(short?.remaining).toBe(75);

    // The combined value is what the Sources page shows for the source.
    const [source] = await api.sourceStatuses();
    expect(source?.id).toBe(CLAUDE_CODE_SOURCE_ID);
    expect(source?.sample).toEqual({
      seven_day: { used_percentage: 50, resets_at: '2026-01-05T09:00:00.000Z' },
      five_hour: { used_percentage: 25, resets_at: '2026-01-01T15:00:00.000Z' },
    });
  });
});

describe('a revoked reporter', () => {
  it('stops working immediately', async () => {
    const api = await harness({ sources: claudeSources });
    const { id, token } = await api.ingest.createReporter('Old laptop');

    expect(
      (
        await api.ingest.push(CLAUDE_CODE_SOURCE_ID, claudeCodePush(), {
          token,
        })
      ).status,
    ).toBe(202);

    expect(await api.ingest.revokeReporter(id)).toBe(true);

    expect(
      (
        await api.ingest.push(CLAUDE_CODE_SOURCE_ID, claudeCodePush(), {
          token,
        })
      ).status,
    ).toBe(401);
  });
});

describe('Claude Code allowances', () => {
  it('appear as weekly and 5-hour gauges on a push', async () => {
    const api = await harness({ sources: claudeSources });
    const { token } = await api.ingest.createReporter('Work laptop');

    expect(await api.gauges.read()).toEqual([]);
    await api.ingest.push(CLAUDE_CODE_SOURCE_ID, claudeCodePush(40, 10), {
      token,
    });

    const gauges = await api.gauges.read();
    expect(gauges.map((gauge) => gauge.id)).toEqual([
      'anthropic.5h',
      'anthropic.week',
    ]);

    const week = gauges.find((gauge) => gauge.id === 'anthropic.week')!;
    expect(week.provider).toBe('anthropic');
    expect(week.label).toBe('Weekly');
    expect(week.capacity).toBe(100);
    // The gauge shows remaining, never used.
    expect(week.remaining).toBe(60);
    expect(week.resetsAt?.toISOString()).toBe('2026-01-05T09:00:00.000Z');

    const short = gauges.find((gauge) => gauge.id === 'anthropic.5h')!;
    expect(short.label).toBe('5-hour');
    expect(short.remaining).toBe(90);
    expect(short.resetsAt?.toISOString()).toBe('2026-01-01T15:00:00.000Z');
  });

  it('reach the device as a new frame on the next poll', async () => {
    const api = await harness({ sources: claudeSources });
    const { token } = await api.ingest.createReporter('Work laptop');

    const first = await api.device().getFrame();
    expect(first.status).toBe(200);

    await api.ingest.push(CLAUDE_CODE_SOURCE_ID, claudeCodePush(), { token });

    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });
    expect(second.status).toBe(200);
    expect(second.etag).not.toBe(first.etag);
  });
});

describe('the Reporters screen', () => {
  it('creates a token, shows the last push per machine, and revokes it', async () => {
    const api = await harness({ sources: claudeSources });

    expect(await api.ingest.listReporters()).toEqual([]);

    const created = await api.ingest.createReporter('Work laptop');
    expect(created.name).toBe('Work laptop');
    expect(created.token.length).toBeGreaterThan(0);
    expect(created.lastPushAt).toBeNull();

    // The plaintext token is shown once; the list never carries it.
    const [listed] = await api.ingest.listReporters();
    expect(listed?.name).toBe('Work laptop');
    expect(listed?.lastPushAt).toBeNull();
    expect(Object.keys(listed ?? {}).some((key) => key === 'token')).toBe(false);

    api.clock.advance(60_000);
    await api.ingest.push(CLAUDE_CODE_SOURCE_ID, claudeCodePush(), {
      token: created.token,
    });
    const [afterPush] = await api.ingest.listReporters();
    expect(afterPush?.lastPushAt?.toISOString()).toBe(
      '2026-01-01T00:01:00.000Z',
    );

    expect(await api.ingest.revokeReporter(created.id)).toBe(true);
    expect(await api.ingest.listReporters()).toEqual([]);
  });
});
