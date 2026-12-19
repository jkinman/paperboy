/**
 * Widget bounds: every widget is clipped to its grid box, so content that is
 * taller or wider than the box can never paint over a neighbouring widget.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { describe, expect, it } from 'vitest';

import { render, type Layout, type Widget } from '../src/rendering';

/** A widget that deliberately paints past its box. */
const overflowing: Widget = () => (
  <div
    style={{
      display: 'flex',
      width: 800,
      height: 320,
      backgroundColor: '#000000',
      flexShrink: 0,
    }}
  />
);

describe('widget bounds', () => {
  it('clips a widget to its grid box so it cannot paint over the next row', async () => {
    const layout: Layout = {
      id: 'overflow',
      widgets: [
        {
          id: 'tall',
          widget: overflowing,
          box: { x: 0, y: 0, w: PANEL_WIDTH, h: 160 },
        },
      ],
    };

    const frame = await render(layout);
    const gray2 = unpackGray2(frame.gray2);

    // Inside the box the widget paints black...
    expect(gray2[100 * PANEL_WIDTH + 400]).toBe(0);
    // ...and below it the panel stays white, clipped at the box edge.
    expect(gray2[200 * PANEL_WIDTH + 400]).toBe(3);
    expect(gray2[(PANEL_HEIGHT - 1) * PANEL_WIDTH + 400]).toBe(3);
  });
});

/** Minimal reader for the packed 4-gray body (two bits per pixel). */
function unpackGray2(packed: Uint8Array): Uint8Array {
  const pixels = new Uint8Array(packed.length * 4);
  for (let index = 0; index < packed.length; index += 1) {
    const byte = packed[index]!;
    pixels[index * 4] = byte & 3;
    pixels[index * 4 + 1] = (byte >> 2) & 3;
    pixels[index * 4 + 2] = (byte >> 4) & 3;
    pixels[index * 4 + 3] = (byte >> 6) & 3;
  }
  return pixels;
}
