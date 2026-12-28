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
});

function decodedPixels(meta: FrameFixtureMeta): number {
  const window = frameFixtureWindow(meta);
  return (window?.w ?? PANEL_WIDTH) * (window?.h ?? PANEL_HEIGHT);
}
