/**
 * Schedules and quiet hours (ticket #22, web/SPEC.md → Schedule, → Quiet hours;
 * protocol/SPEC.md → Rotation, cycling and pinned).
 *
 * The seam is the device's poll. The owner's Schedules-screen actions create the
 * weekly rules; the test then acts as the device over fake time and asserts the
 * layout it is shown, the `X-Paperboy-Next` the server sends, and the state that
 * resumes. Nothing reaches into the database directly.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import type { StoredWidgetInstance } from '../src/layouts/types';
import { EVERY_DAY, WEEKDAYS } from '../src/schedule';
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

/** A stored layout of the hello widget in a box. */
function helloWidgets(x: number, w: number): StoredWidgetInstance[] {
  return [{ id: 'hello', type: 'hello', box: { x, y: 0, w, h: PANEL_HEIGHT } }];
}

/** The layout id of the last frame the device's poll rendered, or null. */
async function shownLayout(api: ApiHarness): Promise<string | null> {
  const frame = await api.lastFrame(api.devToken);
  return frame?.layoutId ?? null;
}

describe('schedules', () => {
  it('switches rotation to its first layout at a boundary, mode unchanged', async () => {
    const api = await harness({ now: '2026-01-05T08:30:00.000Z' });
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
    const eve1 = await api.seedLayout({
      id: 'eve1',
      name: 'Evening 1',
      widgets: helloWidgets(PANEL_WIDTH / 2, PANEL_WIDTH / 2),
    });
    const eve2 = await api.seedLayout({
      id: 'eve2',
      name: 'Evening 2',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const work = await api.dashboard.rotations.create('Work', [
      work1.id,
      work2.id,
    ]);
    const evening = await api.dashboard.rotations.create('Evening', [
      eve1.id,
      eve2.id,
    ]);
    await api.dashboard.setMode('dev', 'cycling');
    await api.dashboard.schedules.create({
      name: 'Weekdays',
      rotationId: work.id,
      days: WEEKDAYS,
      startMinute: 8 * 60,
      endMinute: 18 * 60,
    });
    await api.dashboard.schedules.create({
      name: 'Evenings',
      rotationId: evening.id,
      days: WEEKDAYS,
      startMinute: 18 * 60,
      endMinute: 22 * 60,
    });

    // 08:30, inside the Weekdays window: Work's first layout.
    const morning = await api.device().getFrame();
    expect(morning.status).toBe(200);
    expect(await shownLayout(api)).toBe('work1');
    expect((await api.deviceRecord(api.devToken))?.mode).toBe('cycling');

    // 18:30, past the boundary into Evenings: the new rotation's first layout.
    api.clock.set('2026-01-05T18:30:00.000Z');
    const eveningFrame = await api.device().getFrame();
    expect(eveningFrame.status).toBe(200);
    expect(await shownLayout(api)).toBe('eve1');
    expect((await api.deviceRecord(api.devToken))?.mode).toBe('cycling');
  });

  it('shows the night layout during quiet hours and sleeps until they end', async () => {
    const api = await harness({ now: '2026-01-05T23:00:00.000Z' });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    await api.dashboard.schedules.createQuietHours({
      name: 'Night',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    const frame = await api.device().getFrame();

    expect(frame.status).toBe(200);
    expect(await shownLayout(api)).toBe('night');
    // 23:00 to 07:00: the next poll is at the end of quiet hours, not in a minute.
    expect(frame.next).toBe(8 * 60 * 60);
    expect(api.clock.now().getTime() + (frame.next ?? 0) * 1000).toBe(
      Date.parse('2026-01-06T07:00:00.000Z'),
    );
    // The long interval is recorded, so the sleep is not read as a dead unit.
    expect((await api.deviceRecord(api.devToken))?.nextPollSeconds).toBe(
      8 * 60 * 60,
    );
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
    const work = await api.dashboard.rotations.create('Work', [
      work1.id,
      work2.id,
    ]);
    await api.dashboard.setRotation('dev', work.id);
    await api.dashboard.setLayout('dev', work1.id);
    await api.dashboard.setMode('dev', 'cycling');
    await api.dashboard.schedules.createQuietHours({
      name: 'Night',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    // 22:30 to 07:00: the whole quiet-hours sleep, in seconds.
    const untilDawn = 8 * 60 * 60 + 30 * 60;

    // Quiet hours are open: the night layout is up and the device is told to
    // sleep until they end.
    const quiet = await api.device().getFrame();
    expect(quiet.status).toBe(200);
    expect(await shownLayout(api)).toBe('night');
    expect(quiet.next).toBe(untilDawn);

    // Key1's `next` arrives over HTTP during quiet hours. It advances the
    // device's stored layout (work1 → work2), not the night layout, and the
    // response still draws the night layout with a next-poll that lasts to the
    // end of quiet hours — never the usual minute.
    const pressed = await api.device().pressButton('next');
    expect(pressed.status).toBe(200);
    expect(await shownLayout(api)).toBe('night');
    expect(pressed.next).toBe(untilDawn);
    // The long interval is what offline marking counts, so it is stored too.
    expect((await api.deviceRecord(api.devToken))?.nextPollSeconds).toBe(
      untilDawn,
    );
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe(
      work2.id,
    );

    // Pressing again keeps advancing through the rotation and wraps at the end.
    await api.device().pressButton('next');
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe(
      work1.id,
    );
    await api.device().pressButton('next');
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe(
      work2.id,
    );

    // After quiet hours the device's stored layout and mode resume, on the
    // layout the button moved to.
    api.clock.set('2026-01-06T07:00:30.000Z');
    const after = await api.device().getFrame();
    expect(after.status).toBe(200);
    expect(await shownLayout(api)).toBe('work2');
    const record = await api.deviceRecord(api.devToken);
    expect(record?.rotationId).toBe(work.id);
    expect(record?.mode).toBe('cycling');
  });

  it('evaluates rules in the configured timezone', async () => {
    // 07:30 UTC on Monday is 08:30 in Berlin (inside 08:00–18:00) and 02:30 in
    // New York (outside it): the same instant and rule, two answers.
    const berlin = await harness({ now: '2026-01-05T07:30:00.000Z' });
    await berlin.settings.write({ timezone: 'Europe/Berlin' });
    const berlinWork = await berlin.seedLayout({
      id: 'work',
      name: 'Work',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const berlinIdle = await berlin.seedLayout({
      id: 'idle',
      name: 'Idle',
      widgets: helloWidgets(PANEL_WIDTH / 2, PANEL_WIDTH / 2),
    });
    const berlinWorkRotation = await berlin.dashboard.rotations.create('Work', [
      berlinWork.id,
    ]);
    const berlinIdleRotation = await berlin.dashboard.rotations.create('Idle', [
      berlinIdle.id,
    ]);
    await berlin.dashboard.setRotation('dev', berlinIdleRotation.id);
    await berlin.dashboard.schedules.create({
      name: 'Work',
      rotationId: berlinWorkRotation.id,
      days: WEEKDAYS,
      startMinute: 8 * 60,
      endMinute: 18 * 60,
    });

    const newYork = await harness({ now: '2026-01-05T07:30:00.000Z' });
    await newYork.settings.write({ timezone: 'America/New_York' });
    const nyWork = await newYork.seedLayout({
      id: 'work',
      name: 'Work',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const nyIdle = await newYork.seedLayout({
      id: 'idle',
      name: 'Idle',
      widgets: helloWidgets(PANEL_WIDTH / 2, PANEL_WIDTH / 2),
    });
    const nyWorkRotation = await newYork.dashboard.rotations.create('Work', [
      nyWork.id,
    ]);
    const nyIdleRotation = await newYork.dashboard.rotations.create('Idle', [
      nyIdle.id,
    ]);
    await newYork.dashboard.setRotation('dev', nyIdleRotation.id);
    await newYork.dashboard.schedules.create({
      name: 'Work',
      rotationId: nyWorkRotation.id,
      days: WEEKDAYS,
      startMinute: 8 * 60,
      endMinute: 18 * 60,
    });

    await berlin.device().getFrame();
    expect(await shownLayout(berlin)).toBe('work');

    await newYork.device().getFrame();
    expect(await shownLayout(newYork)).toBe('idle');
  });

  it('lists and removes schedules and quiet hours from the Schedules screen', async () => {
    const api = await harness({ now: '2026-01-05T09:00:00.000Z' });
    const work = await api.seedLayout({
      id: 'work1',
      name: 'Work 1',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const rotation = await api.dashboard.rotations.create('Work', [work.id]);

    const schedule = await api.dashboard.schedules.create({
      name: 'Weekdays',
      rotationId: rotation.id,
      days: WEEKDAYS,
      startMinute: 8 * 60,
      endMinute: 18 * 60,
    });
    const quiet = await api.dashboard.schedules.createQuietHours({
      name: 'Night',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    const schedules = await api.dashboard.schedules.list();
    expect(schedules).toHaveLength(1);
    expect(schedules[0]?.rotationName).toBe('Work');
    expect(schedules[0]?.startMinute).toBe(8 * 60);
    expect(schedules[0]?.endMinute).toBe(18 * 60);

    const quietList = await api.dashboard.schedules.listQuietHours();
    expect(quietList).toHaveLength(1);
    expect(quietList[0]?.layoutName).toBe('Night');
    expect(quietList[0]?.days).toBe(EVERY_DAY);

    expect(await api.dashboard.schedules.remove(schedule.id)).toBe(true);
    expect(await api.dashboard.schedules.list()).toHaveLength(0);
    expect(await api.dashboard.schedules.removeQuietHours(quiet.id)).toBe(true);
    expect(await api.dashboard.schedules.listQuietHours()).toHaveLength(0);
  });
});
