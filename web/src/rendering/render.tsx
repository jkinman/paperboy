/**
 * The frame renderer: a layout of TSX widgets → panel-ready output.
 *
 * Pipeline: compose the widgets on the panel → Satori (TSX → SVG) → resvg
 * (SVG → RGBA pixels) → grayscale → quantise to 4 grays (threshold for text
 * and UI, dither for charts and images) → encode the quantised frame as a PNG
 * and pack `gray2` and `bw1`.
 *
 * It is deterministic given its inputs and the bundled fonts: no network, no
 * clock, no randomness.
 */

import { Resvg } from '@resvg/resvg-js';
import { PANEL_HEIGHT, PANEL_WIDTH, packBw1, packGray2 } from 'protocol';
import satori from 'satori';

import { FONT_FAMILY, loadFonts } from './fonts';
import { Badge } from './badge';
import { encodeGrayPng } from './png';
import { widgetQuantiseRegions } from './widgets';
import {
  type QuantiseRegion,
  quantiseBw1,
  quantiseGray2,
  toGray,
} from './quantise';
import type {
  Layout,
  RenderOptions,
  RenderedFrame,
  WidgetData,
  WidgetInstance,
} from './types';

/** The panel's 4 gray levels: 0 is black, 3 is white. */
const GRAY_LEVELS = 4;

/** Renders a layout to a reviewable PNG and the packed `gray2`/`bw1` bodies. */
export async function render(
  layout: Layout,
  data: WidgetData = {},
  options: RenderOptions = {},
): Promise<RenderedFrame> {
  const width = options.width ?? PANEL_WIDTH;
  const height = options.height ?? PANEL_HEIGHT;
  const background = options.background ?? '#ffffff';

  const element = (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        width,
        height,
        backgroundColor: background,
        fontFamily: FONT_FAMILY,
      }}
    >
      {layout.widgets.map((instance) => placeWidget(instance, data))}
      {options.badge ? <Badge mode={options.badge} /> : null}
    </div>
  );

  const svg = await satori(element, { width, height, fonts: loadFonts() });

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    background,
  });
  const image = resvg.render();
  if (image.width !== width || image.height !== height) {
    throw new Error(
      `resvg produced a ${image.width}x${image.height} image, expected ${width}x${height}`,
    );
  }

  const gray = toGray(image.pixels, width, height);
  const regions: QuantiseRegion[] = layout.widgets.flatMap((instance) => {
    const custom =
      instance.type === undefined
        ? null
        : widgetQuantiseRegions(instance.type, instance.box, instance.settings);
    return (
      custom ?? [{ ...instance.box, mode: instance.quantise ?? 'threshold' }]
    );
  });

  const gray2Pixels = quantiseGray2(gray, width, regions);
  const bw1Pixels = quantiseBw1(gray, width, regions);

  return {
    png: encodeGrayPng(scaleLevels(gray2Pixels), width, height),
    gray2: packGray2(gray2Pixels),
    bw1: packBw1(bw1Pixels),
  };
}

/** Scales 0..3 levels to the 0..255 a grayscale PNG expects. */
function scaleLevels(levels: Uint8Array): Uint8Array {
  const scale = 255 / (GRAY_LEVELS - 1);
  const scaled = new Uint8Array(levels.length);
  for (let pixel = 0; pixel < levels.length; pixel += 1) {
    scaled[pixel] = Math.round(levels[pixel] * scale);
  }
  return scaled;
}

function placeWidget(instance: WidgetInstance, data: WidgetData) {
  const { box } = instance;
  return (
    <div
      key={instance.id}
      style={{
        position: 'absolute',
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        display: 'flex',
        overflow: 'hidden',
      }}
    >
      {instance.widget(data, { width: box.w, height: box.h }, instance.settings)}
    </div>
  );
}
