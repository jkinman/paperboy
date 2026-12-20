import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { SatoriOptions } from 'satori';

export const FONT_FAMILY = 'Inter';

type Font = NonNullable<SatoriOptions['fonts']>[number];

let bundle: Font[] | undefined;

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
