import { describe, expect, it } from 'vitest';

import { helloLayout, render } from '../src/rendering';
import {
  busyAgenda,
  calendarData,
  calendarLayout,
  emptyAgenda,
} from './calendar-fixtures';
import { goodbyeWidget, gradientLayout } from './fixtures';
import { compareGoldenFrame, expectGoldenFrame } from './golden-frame';

describe('the hello frame', () => {
  it('renders to the exact committed golden PNG and packed bytes', async () => {
    const frame = await render(helloLayout);

    // The spec's panel sizes: gray2 is 4 pixels per byte, bw1 is 8.
    expect(frame.gray2).toHaveLength(96_000);
    expect(frame.bw1).toHaveLength(48_000);
    await expectGoldenFrame('hello', frame);
  });

  it('renders the same bytes on every run, from bundled fonts and no network', async () => {
    const first = await render(helloLayout);
    const second = await render(helloLayout);

    expect(second.png).toEqual(first.png);
    expect(second.gray2).toEqual(first.gray2);
    expect(second.bw1).toEqual(first.bw1);
  });

  it('reports a readable byte diff when a widget deliberately changes', async () => {
    const changed = await render({
      ...helloLayout,
      widgets: helloLayout.widgets.map((instance) => ({
        ...instance,
        widget: goodbyeWidget,
      })),
    });

    await expect(compareGoldenFrame('hello', changed)).rejects.toThrow(
      /hello\.gray2: \d+ of 96000 bytes differ.*first at byte \d+.*update-goldens/s,
    );
  });
});

describe('the cycling/pinned badge', () => {
  it('draws a distinct badge for each mode, in committed goldens', async () => {
    const cycling = await render(helloLayout, {}, { badge: 'cycling' });
    const pinned = await render(helloLayout, {}, { badge: 'pinned' });

    // The badge is drawn by the compositor, so both frames differ from the plain
    // hello layout and from each other (#17).
    await expectGoldenFrame('badge-cycling', cycling);
    await expectGoldenFrame('badge-pinned', pinned);

    const plain = await render(helloLayout);
    expect(cycling.gray2).not.toEqual(plain.gray2);
    expect(pinned.gray2).not.toEqual(plain.gray2);
    expect(cycling.gray2).not.toEqual(pinned.gray2);
  });
});

describe('quantisation', () => {
  it('dithers a chart or image region differently from thresholded UI', async () => {
    const dithered = await render(gradientLayout);
    const thresholded = await render({
      ...gradientLayout,
      widgets: gradientLayout.widgets.map((instance) => ({
        ...instance,
        quantise: 'threshold' as const,
      })),
    });

    await expectGoldenFrame('gradient', dithered);
    expect(dithered.gray2).not.toEqual(thresholded.gray2);
  });
});

describe('the calendar frame', () => {
  it('renders a busy day', async () => {
    const frame = await render(calendarLayout, calendarData(busyAgenda));

    expect(frame.gray2).toHaveLength(96_000);
    expect(frame.bw1).toHaveLength(48_000);
    await expectGoldenFrame('calendar-busy', frame);
  });

  it('renders an empty day', async () => {
    const frame = await render(calendarLayout, calendarData(emptyAgenda));

    await expectGoldenFrame('calendar-empty', frame);
  });

  it('renders the busy frame the same bytes on every run', async () => {
    const first = await render(calendarLayout, calendarData(busyAgenda));
    const second = await render(calendarLayout, calendarData(busyAgenda));

    expect(second.gray2).toEqual(first.gray2);
    expect(second.bw1).toEqual(first.bw1);
  });
});
