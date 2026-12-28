import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import type { StoredWidgetInstance } from '../src/layouts/types';
import { quietHoursSecondsRemaining } from '../src/quiet-hours';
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

const NIGHTLY = { enabled: true, startMinute: 22 * 60, endMinute: 7 * 60 };

describe('quiet hours', () => {
  it('keeps the last frame during quiet hours and polls again when they end', async () => {
    const api = await harness({ now: '2026-01-05T23:00:00.000Z' });
    const work = await api.seedLayout({
      id: 'work',
      name: 'Work',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    await api.dashboard.addLayout('dev', work.id);
    await api.settings.write({ quietHours: NIGHTLY });

    const first = await api.device().getFrame();
    expect(first.status).toBe(200);
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe('work');

    api.clock.set('2026-01-05T23:30:00.000Z');
    const quiet = await api.device().getFrame({ ifNoneMatch: first.etag! });

    expect(quiet.status).toBe(304);
    expect(quiet.etag).toBe(first.etag);
    expect(quiet.next).toBe(7 * 60 * 60 + 30 * 60);
    expect((await api.deviceRecord(api.devToken))?.nextPollSeconds).toBe(
      7 * 60 * 60 + 30 * 60,
    );
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe('work');

    api.clock.set('2026-01-06T07:00:30.000Z');
    const after = await api.device().getFrame({ ifNoneMatch: first.etag! });

    expect(after.next).toBe(60);
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe('work');
    expect((await api.deviceRecord(api.devToken))?.mode).toBe('pinned');
    expect((await api.deviceRecord(api.devToken))?.nextPollSeconds).toBe(60);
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
    await api.dashboard.addLayout('dev', work1.id);
    await api.dashboard.addLayout('dev', work2.id);
    await api.dashboard.setMode('dev', 'cycling');
    await api.settings.write({ quietHours: NIGHTLY });

    const untilDawn = 8 * 60 * 60 + 30 * 60;

    const quiet = await api.device().getFrame();
    expect(quiet.next).toBe(untilDawn);

    const pressed = await api.device().pressButton('next');
    expect(pressed.status).toBe(200);
    expect(pressed.next).toBe(untilDawn);
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe(
      work2.id,
    );
    expect((await api.deviceRecord(api.devToken))?.nextPollSeconds).toBe(
      untilDawn,
    );

    const still = await api.device().getFrame({ ifNoneMatch: pressed.etag! });
    expect(still.status).toBe(304);
    expect(still.next).toBe(untilDawn);

    api.clock.set('2026-01-06T07:00:30.000Z');
    const after = await api.device().getFrame();
    expect(after.next).toBe(60);
    expect((await api.deviceRecord(api.devToken))?.mode).toBe('cycling');
  });
});

describe('quiet hours ranges', () => {
  it('covers a range that crosses midnight', () => {
    expect(
      quietHoursSecondsRemaining(
        NIGHTLY,
        new Date('2026-01-05T23:00:00.000Z'),
        'UTC',
      ),
    ).toBe(8 * 60 * 60);
    expect(
      quietHoursSecondsRemaining(
        NIGHTLY,
        new Date('2026-01-06T02:00:00.000Z'),
        'UTC',
      ),
    ).toBe(5 * 60 * 60);
    expect(
      quietHoursSecondsRemaining(
        NIGHTLY,
        new Date('2026-01-05T21:59:00.000Z'),
        'UTC',
      ),
    ).toBeNull();
    expect(
      quietHoursSecondsRemaining(
        NIGHTLY,
        new Date('2026-01-06T07:00:00.000Z'),
        'UTC',
      ),
    ).toBeNull();
  });

  it('covers a range within one day', () => {
    const day = { enabled: true, startMinute: 8 * 60, endMinute: 18 * 60 };
    expect(
      quietHoursSecondsRemaining(day, new Date('2026-01-05T09:00:00.000Z'), 'UTC'),
    ).toBe(9 * 60 * 60);
    expect(
      quietHoursSecondsRemaining(
        day,
        new Date('2026-01-05T19:00:00.000Z'),
        'UTC',
      ),
    ).toBeNull();
  });

  it('is off when disabled or when start and end match', () => {
    expect(
      quietHoursSecondsRemaining(
        { ...NIGHTLY, enabled: false },
        new Date('2026-01-05T23:00:00.000Z'),
        'UTC',
      ),
    ).toBeNull();
    expect(
      quietHoursSecondsRemaining(
        { ...NIGHTLY, endMinute: NIGHTLY.startMinute },
        new Date('2026-01-05T23:00:00.000Z'),
        'UTC',
      ),
    ).toBeNull();
  });

  it('measures the end across the spring-forward DST change', () => {
    expect(
      quietHoursSecondsRemaining(
        NIGHTLY,
        new Date('2026-03-28T23:00:00.000Z'),
        'Europe/London',
      ),
    ).toBe(7 * 60 * 60);
  });

  it('measures the end across the fall-back DST change', () => {
    expect(
      quietHoursSecondsRemaining(
        NIGHTLY,
        new Date('2026-10-24T23:00:00.000Z'),
        'Europe/London',
      ),
    ).toBe(8 * 60 * 60);
  });
});
