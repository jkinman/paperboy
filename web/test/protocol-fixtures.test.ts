/**
 * The protocol fixtures are the firmware's byte-exact contract (spec #1 →
 * Testing Decisions → "Protocol fixtures as the firmware contract").
 *
 * This suite regenerates every fixture from the real server in memory and
 * compares it with the committed file, so a server change that alters the
 * contract fails here until the fixtures are regenerated:
 *
 *   pnpm generate-fixtures
 *
 * Fixtures that wait on a later ticket are committed as `{ stub: true, todo }`
 * markers and listed as todos below until the feature that produces them lands.
 */

import { afterEach, describe, expect, it } from 'vitest';

import {
  PANEL_HEIGHT,
  PANEL_PIXELS,
  PANEL_WIDTH,
  unpackBw1,
  unpackGray2,
} from 'protocol';

import { createApiHarness, type ApiHarness } from './api-harness';
import {
  expectedFrameBodyLength,
  expectCommittedFixtures,
  frameFixtureFormat,
  frameFixtureWindow,
  PENDING_FIXTURES,
  readCommittedFixture,
  readFrameFixtures,
  type FrameFixtureMeta,
} from './protocol-fixtures';

const open: ApiHarness[] = [];

async function harness(): Promise<ApiHarness> {
  const api = await createApiHarness();
  open.push(api);
  return api;
}

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

describe('protocol fixtures', () => {
  it('regenerates from the real server and matches the committed files', async () => {
    const api = await harness();

    await expectCommittedFixtures(api);
  });

  it('gives every frame fixture a body whose length matches its format and window', async () => {
    const fixtures = await readFrameFixtures();
    // The real frames the server serves today are covered; a stub is skipped.
    expect(fixtures.map((fixture) => fixture.name)).toContain('frame-full.json');

    for (const { name, meta } of fixtures) {
      const body = await readCommittedFixture(meta.body);
      expect(body, `${name} body length`).toHaveLength(
        expectedFrameBodyLength(meta),
      );
    }
  });

  it('decodes every frame fixture with the protocol codec', async () => {
    const fixtures = await readFrameFixtures();
    expect(fixtures.map((fixture) => fixture.name)).toContain('frame-full.json');

    for (const { name, meta } of fixtures) {
      const body = await readCommittedFixture(meta.body);

      if (frameFixtureFormat(meta) === 'gray2') {
        expect(unpackGray2(body), name).toHaveLength(PANEL_PIXELS);
      } else {
        const window = frameFixtureWindow(meta);
        expect(unpackBw1(body, window), name).toHaveLength(decodedPixels(meta));
      }
    }
  });

  it('stubs every fixture that waits on a later ticket with a TODO', async () => {
    for (const pending of PENDING_FIXTURES) {
      const committed: unknown = JSON.parse(
        new TextDecoder().decode(await readCommittedFixture(pending.name)),
      );

      expect(committed, pending.name).toMatchObject({ stub: true });
      expect((committed as { todo?: string }).todo, pending.name).toBe(
        pending.todo,
      );
    }
  });

  describe('waiting on later tickets', () => {
    for (const pending of PENDING_FIXTURES) {
      it.todo(`${pending.name} — ${pending.todo}`);
    }
  });
});

/** The pixels a `bw1` fixture's window covers, or the full panel without one. */
function decodedPixels(meta: FrameFixtureMeta): number {
  const window = frameFixtureWindow(meta);
  return (window?.w ?? PANEL_WIDTH) * (window?.h ?? PANEL_HEIGHT);
}
