import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { SatoriOptions } from 'satori';

export const FONT_FAMILY = 'Inter';

export const DISPLAY_FAMILY = 'Inter Display';

type Font = NonNullable<SatoriOptions['fonts']>[number];

let bundle: Font[] | undefined;

export function loadFonts(): Font[] {
  bundle ??= [
    readFont(FONT_FAMILY, 'fonts/Inter-Regular.ttf', 400),
    readFont(FONT_FAMILY, 'fonts/Inter-SemiBold.ttf', 600),
    readFont(FONT_FAMILY, 'fonts/Inter-ExtraBold.ttf', 800),
    readFont(DISPLAY_FAMILY, 'fonts/InterDisplay-Black.ttf', 900),
  ];
  return bundle;
}

function readFont(name: string, file: string, weight: Font['weight']): Font {
  return {
    name,
    weight,
    style: 'normal',
    data: readFileSync(fileURLToPath(new URL(file, import.meta.url))),
  };
}
