/**
 * The refresh planner through the device's eyes (web/SPEC.md → Frame service,
 * protocol/SPEC.md → Refresh policy).
 *
 * A device polls `GET /api/v1/frame`; the server diffs the frame it is about to
 * send against the device's last frame and chooses the refresh kind. These
 * tests act as a device through the in-process API harness (Seam 1) and read the
 * `X-Paperboy-Refresh`, `X-Paperboy-Format` and `X-Paperboy-Window` headers and
 * the decoded body, exactly as firmware would.
 */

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

    // One widget's number changes: the smallest kind of update.
    api.frameInputs.set({ data: { value: '2' } });
    api.clock.advance(60_000);
    const partial = await api.device().getFrame({ ifNoneMatch: first.etag! });

    expect(partial.status).toBe(200);
    expect(partial.refresh).toBe('partial');
    expect(partial.format).toBe('bw1');

    // The window is aligned on x and width, so its rows map onto whole bytes...
    const window = partial.window;
    expect(window).toBeDefined();
    expect(window!.x % 8).toBe(0);
    expect(window!.w % 8).toBe(0);
    // ...and the body covers only the window: w * h / 8 bytes.
    expect(partial.body).toHaveLength((window!.w * window!.h) / 8);
    expect(partial.bw1).toHaveLength(window!.w * window!.h);

    // The change is confined to the widget that changed, well under the
    // small/large threshold, so it is a partial rather than a fast refresh.
    expect(window!.x).toBeGreaterThanOrEqual(24);
    expect(window!.y).toBeGreaterThanOrEqual(40);
    expect(window!.x + window!.w).toBeLessThanOrEqual(24 + 112);
    expect(window!.y + window!.h).toBeLessThanOrEqual(40 + 64);
    expect(window!.w * window!.h).toBeLessThan(PARTIAL_MAX_PIXELS);

    // A second small change is still a partial: the server diffs against what
    // the device is showing, not just against the first frame.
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

    // A change the widget does not draw: the inputs hash moves, the pixels do
    // not, so the device gets the frame it already shows under the new ETag.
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

    // Half the panel goes black: far more than a partial is worth.
    api.frameInputs.set({ data: { block: true } });
    api.clock.advance(60_000);
    const fast = await api.device().getFrame();

    expect(fast.status).toBe(200);
    expect(fast.refresh).toBe('fast');
    expect(fast.format).toBe('bw1');
    expect(fast.headers.get('x-paperboy-window')).toBeNull();
    // A fast refresh is one whole-screen 1-bit body: 48,000 bytes.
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

    await api.device().getFrame(); // full at T+0

    api.clock.advance(60_000);
    api.frameInputs.set({ data: { value: '2' } });
    const early = await api.device().getFrame(); // T+1 min
    expect(early.refresh).toBe('partial');

    // 29 minutes after the last full: still small enough for a partial.
    api.clock.advance(28 * 60_000);
    api.frameInputs.set({ data: { value: '3' } });
    const before = await api.device().getFrame(); // T+29 min
    expect(before.refresh).toBe('partial');

    // Past 30 minutes since the last full: the next change is a full gray2.
    api.clock.advance(2 * 60_000);
    api.frameInputs.set({ data: { value: '4' } });
    const after = await api.device().getFrame(); // T+31 min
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

    // A different layout, even with one small change on it, needs 4 grays.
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

    // The device enforces "full after 5 non-full refreshes" with ?full=1.
    const forced = await api.device().getFrame({
      full: true,
      ifNoneMatch: partial.etag!,
    });
    expect(forced.status).toBe(200);
    expect(forced.refresh).toBe('full');
    expect(forced.format).toBe('gray2');
    expect(forced.headers.get('x-paperboy-window')).toBeNull();
    expect(forced.body).toHaveLength(96_000);

    // Even with nothing changed, ?full=1 draws a full frame rather than a 304.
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

    // A full-width band that changes is exactly the threshold at 120 px tall...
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

    // ...and just over it at 128 px tall it becomes a fast refresh.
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
