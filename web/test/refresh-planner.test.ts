import { PANEL_PIXELS, PANEL_WIDTH } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { PARTIAL_MAX_PIXELS } from '../src/frame/refresh-planner';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeFrameInputs } from './fake-frame-inputs';
import { blockLayout, valueLayout } from './fixtures';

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

describe('GET /api/v1/frame: choosing the refresh kind', () => {
  it('sends a one-widget value change as a partial window', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: valueLayout,
        data: { value: '1' },
      }),
    });

    const first = await api.device().getFrame();
    expect(first.refresh).toBe('full');

    api.frameInputs.set({ data: { value: '2' } });
    api.clock.advance(60_000);
    const partial = await api.device().getFrame({ ifNoneMatch: first.etag! });

    expect(partial.status).toBe(200);
    expect(partial.refresh).toBe('partial');
    expect(partial.format).toBe('bw1');

    const window = partial.window;
    expect(window).toBeDefined();
    expect(window!.x % 8).toBe(0);
    expect(window!.w % 8).toBe(0);
    expect(partial.body).toHaveLength((window!.w * window!.h) / 8);
    expect(partial.bw1).toHaveLength(window!.w * window!.h);

    expect(window!.x).toBeGreaterThanOrEqual(24);
    expect(window!.y).toBeGreaterThanOrEqual(40);
    expect(window!.x + window!.w).toBeLessThanOrEqual(24 + 112);
    expect(window!.y + window!.h).toBeLessThanOrEqual(40 + 64);
    expect(window!.w * window!.h).toBeLessThan(PARTIAL_MAX_PIXELS);

    api.clock.advance(60_000);
    api.frameInputs.set({ data: { value: '3' } });
    const next = await api.device().getFrame({ ifNoneMatch: partial.etag! });
    expect(next.refresh).toBe('partial');
    expect(next.body).toHaveLength((next.window!.w * next.window!.h) / 8);
  });

  it('keeps the shown frame, under a new ETag, when the pixels do not change', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: valueLayout,
        data: { value: '1' },
      }),
    });

    const first = await api.device().getFrame();

    api.frameInputs.set({ data: { value: '1', unseen: 42 } });
    const idle = await api.device().getFrame({ ifNoneMatch: first.etag! });

    expect(idle.status).toBe(200);
    expect(idle.etag).not.toBe(first.etag);
    expect(idle.body).toEqual(first.body);
  });

  it('sends a large change as a fast, whole-screen bw1 frame', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: blockLayout('large', { x: 0, y: 0, w: PANEL_WIDTH, h: 240 }),
        data: { block: false },
      }),
    });

    await api.device().getFrame();

    api.frameInputs.set({ data: { block: true } });
    api.clock.advance(60_000);
    const fast = await api.device().getFrame();

    expect(fast.status).toBe(200);
    expect(fast.refresh).toBe('fast');
    expect(fast.format).toBe('bw1');
    expect(fast.headers.get('x-paperboy-window')).toBeNull();
    expect(fast.body).toHaveLength(48_000);
    expect(fast.bw1).toHaveLength(PANEL_PIXELS);
  });

  it('falls back to full once 30 minutes have passed since the last full', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: valueLayout,
        data: { value: '1' },
      }),
    });

    await api.device().getFrame();

    api.clock.advance(60_000);
    api.frameInputs.set({ data: { value: '2' } });
    const early = await api.device().getFrame();
    expect(early.refresh).toBe('partial');

    api.clock.advance(28 * 60_000);
    api.frameInputs.set({ data: { value: '3' } });
    const before = await api.device().getFrame();
    expect(before.refresh).toBe('partial');

    api.clock.advance(2 * 60_000);
    api.frameInputs.set({ data: { value: '4' } });
    const after = await api.device().getFrame();
    expect(after.refresh).toBe('full');
    expect(after.format).toBe('gray2');
    expect(after.body).toHaveLength(96_000);
  });

  it('sends a layout change as a full gray2 frame', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: valueLayout,
        data: { value: '1' },
      }),
    });

    const first = await api.device().getFrame();
    expect(first.refresh).toBe('full');

    api.frameInputs.set({
      layout: blockLayout('switched', { x: 0, y: 0, w: 24, h: 24 }),
    });
    api.clock.advance(60_000);
    const switched = await api.device().getFrame({ ifNoneMatch: first.etag! });

    expect(switched.refresh).toBe('full');
    expect(switched.format).toBe('gray2');
    expect(switched.body).toHaveLength(96_000);
  });

  it('returns a full gray2 frame for ?full=1 whatever the state', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: valueLayout,
        data: { value: '1' },
      }),
    });

    const first = await api.device().getFrame();
    api.clock.advance(60_000);
    api.frameInputs.set({ data: { value: '2' } });
    const partial = await api.device().getFrame();
    expect(partial.refresh).toBe('partial');

    const forced = await api.device().getFrame({
      full: true,
      ifNoneMatch: partial.etag!,
    });
    expect(forced.status).toBe(200);
    expect(forced.refresh).toBe('full');
    expect(forced.format).toBe('gray2');
    expect(forced.headers.get('x-paperboy-window')).toBeNull();
    expect(forced.body).toHaveLength(96_000);

    const again = await api.device().getFrame({
      full: true,
      ifNoneMatch: forced.etag!,
    });
    expect(again.status).toBe(200);
    expect(again.refresh).toBe('full');
    expect(again.format).toBe('gray2');
  });

  it('switches at the small/large threshold, a named constant', async () => {
    expect(PARTIAL_MAX_PIXELS).toBe(96_000);

    const at = await harness({
      frameInputs: createFakeFrameInputs({
        layout: blockLayout('at-threshold', {
          x: 0,
          y: 0,
          w: PANEL_WIDTH,
          h: 120,
        }),
        data: { block: false },
      }),
    });
    await at.device().getFrame();
    at.frameInputs.set({ data: { block: true } });
    at.clock.advance(60_000);
    const atThreshold = await at.device().getFrame();
    expect(atThreshold.refresh).toBe('partial');
    expect(atThreshold.window).toEqual({ x: 0, y: 0, w: PANEL_WIDTH, h: 120 });

    const over = await harness({
      frameInputs: createFakeFrameInputs({
        layout: blockLayout('over-threshold', {
          x: 0,
          y: 0,
          w: PANEL_WIDTH,
          h: 128,
        }),
        data: { block: false },
      }),
    });
    await over.device().getFrame();
    over.frameInputs.set({ data: { block: true } });
    over.clock.advance(60_000);
    const overThreshold = await over.device().getFrame();
    expect(overThreshold.refresh).toBe('fast');
    expect(overThreshold.window).toBeUndefined();
  });
});
