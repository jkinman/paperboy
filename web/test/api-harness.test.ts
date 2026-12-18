import { gzipSync } from 'node:zlib';

import { packGray2 } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS } from '../src/settings/settings';
import { createApiHarness, type ApiHarness } from './api-harness';
import { decodeFrameResponse } from './frame-decoder';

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

describe('the API test harness', () => {
  it('gives each harness its own in-memory database', async () => {
    const first = await harness();
    const second = await harness();
    await first.seedDevice({ token: 'only-in-first', id: 'device-first' });

    // A device that exists in one harness is a stranger to the other.
    expect((await first.device({ token: 'only-in-first' }).getFrame()).status).toBe(
      200,
    );
    expect(
      (await second.device({ token: 'only-in-first' }).getFrame()).status,
    ).toBe(401);
  });

  it('seeds and authenticates a device with an arbitrary token', async () => {
    const api = await harness();

    await api.seedDevice({
      token: 'device-token-2',
      id: 'device-2',
      name: 'Second unit',
      hwId: 'hw-2',
    });

    const frame = await api.device({ token: 'device-token-2' }).getFrame();
    expect(frame.status).toBe(200);
  });

  it('drives the server from a clock a test controls', async () => {
    const api = await harness({ now: '2026-03-01T08:00:00.000Z' });

    await api.device().getFrame();
    const first = await api.deviceRecord(api.devToken);
    expect(first?.createdAt.toISOString()).toBe('2026-03-01T08:00:00.000Z');
    expect(first?.lastSeenAt?.toISOString()).toBe('2026-03-01T08:00:00.000Z');

    api.clock.advance(60_000);
    await api.device().getFrame();
    const second = await api.deviceRecord(api.devToken);
    expect(second?.lastSeenAt?.toISOString()).toBe('2026-03-01T08:01:00.000Z');
  });

  it('injects programmable fake source fetchers', async () => {
    const api = await harness();
    api.fetchers.value('weather', { high: 20 });

    const result = await api.deps.fetchers.weather!({
      settings: DEFAULT_SETTINGS,
      now: api.clock.now(),
    });

    expect(result).toEqual({ high: 20 });
    expect(api.fetchers.calls).toEqual(['weather']);
  });

  it('fails a request for a route the harness does not know', async () => {
    const api = await harness();

    const response = await api.request('/api/v1/nope');

    expect(response.status).toBe(404);
  });

  it('decodes a gzipped frame body the way the device does', async () => {
    const body = packGray2(new Uint8Array(800 * 480).fill(3));
    const compressed = gzipSync(body);
    const buffer = new ArrayBuffer(compressed.byteLength);
    new Uint8Array(buffer).set(compressed);

    const frame = await decodeFrameResponse(
      new Response(buffer, {
        status: 200,
        headers: {
          'content-encoding': 'gzip',
          'x-paperboy-format': 'gray2',
          'x-paperboy-refresh': 'full',
          'x-paperboy-next': '60',
        },
      }),
    );

    // The raw bytes are smaller; the decoded body is exactly what unpacks.
    expect(frame.rawBody.length).toBeLessThan(96_000);
    expect(frame.body).toHaveLength(96_000);
    expect(frame.gray2).toHaveLength(800 * 480);
    expect(frame.format).toBe('gray2');
    expect(frame.refresh).toBe('full');
    expect(frame.next).toBe(60);
  });
});
