/**
 * The frame service through the device's eyes (web/SPEC.md → Modules → Frame
 * service, protocol/SPEC.md → Frame response headers).
 *
 * A device polls `GET /api/v1/frame`; the server renders the frame on demand,
 * caches it per device by a hash of its inputs and serves that hash as the
 * `ETag`. Nothing changed means `304` and no work; an input change means a new
 * `ETag`; the body is gzipped when that is smaller; and the last frame sent is
 * kept per device for diffing and the dashboard thumbnail.
 */

import { afterEach, describe, expect, it } from 'vitest';

import { createApiHarness, type ApiHarness } from './api-harness';
import { gradientLayout } from './fixtures';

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

describe('GET /api/v1/frame: caching and ETag', () => {
  it('answers a poll with no input change as 304 and does not render again', async () => {
    const api = await harness();

    const first = await api.device().getFrame();
    expect(first.status).toBe(200);
    expect(first.etag).toBeTruthy();

    const renderedAt = (await api.lastFrame(api.devToken))?.renderedAt;
    expect(renderedAt).toBeInstanceOf(Date);

    api.clock.advance(60_000);
    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });

    // The device is told nothing changed and gets no body...
    expect(second.status).toBe(304);
    expect(second.body).toHaveLength(0);
    expect(second.etag).toBe(first.etag);

    // ...and the stored frame proves the server did not render it again:
    // rendering is the only thing that writes `renderedAt`.
    const stored = await api.lastFrame(api.devToken);
    expect(stored?.renderedAt.toISOString()).toBe(renderedAt!.toISOString());
  });

  it('returns 200 with a new ETag when an input changes', async () => {
    const api = await harness();

    const first = await api.device().getFrame();
    expect(first.status).toBe(200);

    // A source update, a badge change, a layout switch: any of these is a new
    // frame input. Changing the layout is the most visible.
    api.frameInputs.set({ layout: gradientLayout });
    api.clock.advance(60_000);
    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });

    expect(second.status).toBe(200);
    expect(second.etag).toBeTruthy();
    expect(second.etag).not.toBe(first.etag);
    expect(second.body).toHaveLength(96_000);
    expect(second.gray2).not.toEqual(first.gray2);
  });

  it('serves the cached frame without an If-None-Match, with the same ETag', async () => {
    const api = await harness();

    const first = await api.device().getFrame();
    api.clock.advance(60_000);
    const second = await api.device().getFrame();

    expect(second.status).toBe(200);
    expect(second.etag).toBe(first.etag);
    expect(second.body).toEqual(first.body);
  });
});

describe('GET /api/v1/frame: gzip', () => {
  it('gzips the body when that is smaller and keeps the decoded length exact', async () => {
    const api = await harness();

    const frame = await api.device().getFrame();

    expect(frame.headers.get('content-encoding')).toBe('gzip');
    expect(frame.rawBody.length).toBeLessThan(frame.body.length);
    // 800x480 at 4 pixels per byte is exactly 96,000 bytes after decoding.
    expect(frame.body).toHaveLength(96_000);
    expect(frame.gray2).toHaveLength(800 * 480);
  });
});

describe('GET /api/v1/frame: the last frame sent', () => {
  it('records the last frame sent per device', async () => {
    const api = await harness();

    const frame = await api.device().getFrame();
    const stored = await api.lastFrame(api.devToken);

    expect(stored).not.toBeNull();
    expect(stored?.etag).toBe(frame.etag);
    expect(stored?.format).toBe('gray2');
    // The stored frame is what a later diff and the dashboard thumbnail use.
    expect(stored?.body).toEqual(frame.body);
    expect(stored?.png.length).toBeGreaterThan(0);
  });

  it('keeps a separate last frame per device', async () => {
    const api = await harness();
    await api.seedDevice({ token: 'unit-two', id: 'unit-two' });

    // Device one polls the hello frame...
    const first = await api.device().getFrame();

    // ...the inputs then change (a layout switch), and only device two polls.
    api.frameInputs.set({ layout: gradientLayout });
    const second = await api.device({ token: 'unit-two' }).getFrame();

    // Each device keeps its own last frame under the inputs it saw.
    expect(first.etag).not.toBe(second.etag);
    expect((await api.lastFrame(api.devToken))?.etag).toBe(first.etag);
    expect((await api.lastFrame('unit-two'))?.etag).toBe(second.etag);
  });
});
