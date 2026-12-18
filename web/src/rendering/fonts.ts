/**
 * The fonts the frame renderer draws with, bundled in `fonts/` and read from
 * disk so rendering is deterministic and needs no network.
 *
 * **Font decision (settles the spec's open question).** Inter, static
 * Regular (400) and SemiBold (600). Inter's uniform stroke widths and large
 * x-height keep small text legible, and its stems are close to whole pixels at
 * the sizes frames use. Satori and resvg do no hinting, so crispness comes from
 * thresholding the anti-aliased output to the panel's 4 grays rather than from
 * the rasteriser. See web/SPEC.md → Open questions.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { SatoriOptions } from 'satori';

/** The CSS `font-family` widgets should use. */
export const FONT_FAMILY = 'Inter';

type Font = NonNullable<SatoriOptions['fonts']>[number];

let bundle: Font[] | undefined;

/** The bundled font weights, read and cached on first use. */
export function loadFonts(): Font[] {
  bundle ??= [
    readFont('fonts/Inter-Regular.ttf', 400),
    readFont('fonts/Inter-SemiBold.ttf', 600),
  ];
  return bundle;
}

function readFont(file: string, weight: Font['weight']): Font {
  return {
    name: FONT_FAMILY,
    weight,
    style: 'normal',
    data: readFileSync(fileURLToPath(new URL(file, import.meta.url))),
  };
}
