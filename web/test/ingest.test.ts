/**
 * Reporter ingest (ticket #25; web/SPEC.md → Modules → Ingest service).
 *
 * One seam: the ingest HTTP API plus the ingest module's reporter store. A test
 * creates a reporter token, pushes a body the way a reporter would, then
 * observes what the owner and the device see. Nothing reaches into the
 * database directly.
 *
 * No shipped source is push-fed any more (Claude usage is fetched by the server,
 * see claude-code.test.ts), so these tests register a small push-fed fixture
 * source that sums a counter across machines.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import type {
  IngestPushSample,
  SourceDefinition,
} from '../src/sources/registry';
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

/** The fixture source's id. */
const COUNTER_SOURCE_ID = 'counter';

/** A push-fed source whose value is the sum of every machine's `count`. */
const counterSource: SourceDefinition = {
  id: COUNTER_SOURCE_ID,
  ingest: {
    schema: z.object({ count: z.number().min(0) }),
    combine: (samples: readonly IngestPushSample[]) => ({
      count: samples.reduce(
        (sum, sample) => sum + (sample.value as { count: number }).count,
        0,
      ),
    }),
    readings: () => [],
  },
};

const pushSources = [counterSource];

/** A push body for the fixture source. */
function counterPush(count = 1) {
  return { count };
}

describe('a reporter push', () => {
  it('accepts a good token, refuses a bad one and a malformed body', async () => {
    const api = await harness({ sources: pushSources });
    const { token } = await api.ingest.createReporter('Work laptop');

    const accepted = await api.ingest.push(
      COUNTER_SOURCE_ID,
      counterPush(),
      { token },
    );
    expect(accepted.status).toBe(202);

    const badToken = await api.ingest.push(
      COUNTER_SOURCE_ID,
      counterPush(),
      { token: 'not-a-real-token' },
    );
    expect(badToken.status).toBe(401);

    const malformed = await api.ingest.push(
      COUNTER_SOURCE_ID,
      { count: 'lots' },
      { token },
    );
    expect(malformed.status).toBe(400);

    const negative = await api.ingest.push(
      COUNTER_SOURCE_ID,
      { count: -1 },
      { token },
    );
    expect(negative.status).toBe(400);
  });

  it('refuses a push to a source it does not know', async () => {
    const api = await harness({ sources: pushSources });
    const { token } = await api.ingest.createReporter('Work laptop');

    const response = await api.ingest.push('no-such-source', {}, { token });
    expect(response.status).toBe(404);
  });
});

describe('several machines', () => {
  it('combines their pushes per source', async () => {
    const api = await harness({ sources: pushSources });
    const work = await api.ingest.createReporter('Work laptop');
    const home = await api.ingest.createReporter('Home laptop');

    await api.ingest.push(COUNTER_SOURCE_ID, counterPush(30), {
      token: work.token,
    });
    await api.ingest.push(COUNTER_SOURCE_ID, counterPush(20), {
      token: home.token,
    });

    // The combined value is what the Sources page shows for the source.
    const [source] = await api.sourceStatuses();
    expect(source?.id).toBe(COUNTER_SOURCE_ID);
    expect(source?.sample).toEqual({ count: 50 });
  });
});

describe('a revoked reporter', () => {
  it('stops working immediately', async () => {
    const api = await harness({ sources: pushSources });
    const { id, token } = await api.ingest.createReporter('Old laptop');

    expect(
      (
        await api.ingest.push(COUNTER_SOURCE_ID, counterPush(), {
          token,
        })
      ).status,
    ).toBe(202);

    expect(await api.ingest.revokeReporter(id)).toBe(true);

    expect(
      (
        await api.ingest.push(COUNTER_SOURCE_ID, counterPush(), {
          token,
        })
      ).status,
    ).toBe(401);
  });
});

describe('the reporter store', () => {
  it('creates a token, shows the last push per machine, and revokes it', async () => {
    const api = await harness({ sources: pushSources });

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
    await api.ingest.push(COUNTER_SOURCE_ID, counterPush(), {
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
