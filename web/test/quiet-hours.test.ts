import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import type { StoredWidgetInstance } from '../src/layouts/types';
import { EVERY_DAY } from '../src/quiet-hours';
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

function helloWidgets(x: number, w: number): StoredWidgetInstance[] {
  return [{ id: 'hello', type: 'hello', box: { x, y: 0, w, h: PANEL_HEIGHT } }];
}

async function shownLayout(api: ApiHarness): Promise<string | null> {
  const frame = await api.lastFrame(api.devToken);
  return frame?.layoutId ?? null;
}

describe('quiet hours', () => {
  it('shows the night layout during quiet hours and sleeps until they end', async () => {
    const api = await harness({ now: '2026-01-05T23:00:00.000Z' });
    const work = await api.seedLayout({
      id: 'work',
      name: 'Work',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    await api.dashboard.addLayout('dev', work.id);
    await api.settings.createQuietHours({
      name: 'Night',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    const frame = await api.device().getFrame();

    expect(frame.status).toBe(200);
    expect(await shownLayout(api)).toBe('night');
    expect(frame.next).toBe(8 * 60 * 60);
    expect(api.clock.now().getTime() + (frame.next ?? 0) * 1000).toBe(
      Date.parse('2026-01-06T07:00:00.000Z'),
    );
    expect((await api.deviceRecord(api.devToken))?.nextPollSeconds).toBe(
      8 * 60 * 60,
    );
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual(['work']);
  });

  it('honours a button during quiet hours and resumes afterwards', async () => {
    const api = await harness({ now: '2026-01-05T22:30:00.000Z' });
    const work1 = await api.seedLayout({
      id: 'work1',
      name: 'Work 1',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const work2 = await api.seedLayout({
      id: 'work2',
      name: 'Work 2',
      widgets: helloWidgets(PANEL_WIDTH / 2, PANEL_WIDTH / 2),
    });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    await api.dashboard.addLayout('dev', work1.id);
    await api.dashboard.addLayout('dev', work2.id);
    await api.dashboard.setMode('dev', 'cycling');
    await api.settings.createQuietHours({
      name: 'Night',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    const untilDawn = 8 * 60 * 60 + 30 * 60;

    const quiet = await api.device().getFrame();
    expect(quiet.status).toBe(200);
    expect(await shownLayout(api)).toBe('night');
    expect(quiet.next).toBe(untilDawn);

    const pressed = await api.device().pressButton('next');
    expect(pressed.status).toBe(200);
    expect(await shownLayout(api)).toBe('night');
    expect(pressed.next).toBe(untilDawn);
    expect((await api.deviceRecord(api.devToken))?.nextPollSeconds).toBe(
      untilDawn,
    );
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe(
      work2.id,
    );

    await api.device().pressButton('next');
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe(
      work1.id,
    );
    await api.device().pressButton('next');
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe(
      work2.id,
    );

    api.clock.set('2026-01-06T07:00:30.000Z');
    const after = await api.device().getFrame();
    expect(after.status).toBe(200);
    expect(await shownLayout(api)).toBe('work2');
    const record = await api.deviceRecord(api.devToken);
    expect(record?.mode).toBe('cycling');
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual([work1.id, work2.id]);
  });
});
