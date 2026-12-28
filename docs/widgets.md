# Writing a widget

A widget is a TSX function that turns data into one region of the screen. paperboy draws the whole frame on the server with [Satori](https://github.com/vercel/satori), rasterises it with resvg, and quantises it to the panel's greys. A widget never fetches anything and never touches the network: it is a pure function of the data it is handed.

The minimal example is [`web/src/rendering/widgets/hello.tsx`](../web/src/rendering/widgets/hello.tsx). This guide walks through it and then through everything you do to add a widget of your own.

## The `Widget` type

The type lives in [`web/src/rendering/types.ts`](../web/src/rendering/types.ts):

```ts
export type Widget = (
  data: WidgetData,
  size: WidgetSize,
  settings?: Readonly<Record<string, unknown>>,
) => ReactNode;
```

- `data` is the frame's data, built once per frame in [`web/src/frame/inputs.ts`](../web/src/frame/inputs.ts): `{ sources, settings, gauges, weekLeft }`.
- `size` is `{ width, height }`, the pixel box the widget was placed in.
- `settings` is this instance's per-widget settings, already validated.

Return JSX. Satori supports a subset of CSS: flexbox, no grid, and inline SVG for charts. Keep everything inline-styled, the way the built-in widgets do.

## Sizes

The panel is 800 × 480, divided into a **4 × 3 grid of 200 × 160 cells** ([`protocol/src/frame-codec.ts`](../protocol/src/frame-codec.ts)). A widget instance snaps to whole cells, so it can be full (4 × 3 = 800 × 480), half (2 × 3 = 400 × 480), a 2 × 2, or a single 200 × 160 cell.

A widget is given the resulting box in pixels and lays itself out from `size.width` and `size.height`. `hello.tsx` does exactly that: it picks a smaller type size when it is narrow or short, and shortens its caption:

```tsx
const narrow = size.width <= 200;
const short = size.height <= 160;
```

Golden frames cover the common sizes, so make sure the widget reads well at each (see below).

## The shared kit

[`web/src/rendering/widgets/kit.tsx`](../web/src/rendering/widgets/kit.tsx) is the shared vocabulary. It exports the four panel greys and the pieces most widgets are built from:

| Export | What it gives you |
|---|---|
| `INK`, `DARK`, `LIGHT`, `PAPER` | The four greys: `#000000`, `#555555`, `#aaaaaa`, `#ffffff` |
| `DISPLAY` | The display font family, for the big numbers |
| `Panel` | A white panel with the black label band and padded body |
| `Band` | Just the black label band |
| `EmptyPanel` | A panel with a centered message, for "no data yet" |
| `Pill` | A small black/white label |
| `SegmentBar` | A segmented bar, with an optional week-left chevron |
| `SectionLabel` | A small uppercase section heading |
| `gutter(size)`, `ellipsis` | Padding and text-truncation helpers |

`hello.tsx` uses `Panel`, `DISPLAY` and `DARK` and nothing else.

## Where the data comes from

Widgets read source values from `data.sources`, a record keyed by source id. Source modules live in [`web/src/sources/`](../web/src/sources/) and are registered in `appSources` in [`web/src/sources/definitions.ts`](../web/src/sources/definitions.ts). A source has an id, an optional fetch interval and a zod schema, and stores its last good value plus its last error. The cron refreshes the sources that are due; the frame then hands the stored values to the widget.

A widget narrows its own slice with a type guard. `ai-usage.tsx` keeps a small helper for it:

```ts
function sourceValue<T>(
  data: WidgetData,
  id: string,
  guard: (value: unknown) => value is T,
): T | null {
  const sources = data.sources;
  if (typeof sources !== 'object' || sources === null) {
    return null;
  }
  const value = (sources as Record<string, unknown>)[id];
  return guard(value) ? value : null;
}
```

Gauges are read from `data.gauges` and the week-left marks from `data.weekLeft`, both assembled from the same readings in `web/src/frame/inputs.ts`.

## Settings

Per-instance settings schemas live in [`web/src/rendering/widget-settings.ts`](../web/src/rendering/widget-settings.ts). Add a `z.strictObject` and register it in `WIDGET_SETTINGS_SCHEMAS` under the widget's type id; a widget with no options gets `z.strictObject({})`. `parseWidgetSettings(type, raw)` validates a settings object against the schema, and the widget reads its own settings back with a small helper that fills in defaults, the way `readWeatherSettings` and `readGaugeSettings` do.

## Register it

1. Write the widget in `web/src/rendering/widgets/<name>.tsx`, exporting the function.
2. Import it and add it to `WIDGETS` in [`web/src/rendering/widgets/index.ts`](../web/src/rendering/widgets/index.ts), keyed by its type id.
3. Add the type id to `WIDGET_SETTINGS_SCHEMAS` in `web/src/rendering/widget-settings.ts`.
4. Add an entry to `WIDGET_METADATA` in [`web/src/layouts/editor.ts`](../web/src/layouts/editor.ts): the editor label, the default span in cells, and the settings fields to show. Without it the editor falls back to a humanised id, a 2 × 1 default and no fields.
5. Export it from [`web/src/rendering/index.ts`](../web/src/rendering/index.ts) if tests or other modules need it directly.

That is the whole list. The layout editor lists the widgets from `WIDGETS`, and when a frame is rendered each stored instance resolves its type through `widgetFor`, so a registered widget appears everywhere at once.

## The palette and quantising

The frame is drawn once as one SVG, rasterised, converted to grey, and then quantised in [`web/src/rendering/quantise.ts`](../web/src/rendering/quantise.ts):

- **`gray2`**: four levels (2 bits per pixel), the panel's real greys.
- **`bw1`**: one bit per pixel, for the fast partial refresh.

Each widget box is quantised on its own. The default is `threshold`, which snaps each pixel to the nearest of the four greys; a box can set `quantise: 'dither'` for a 4 × 4 Bayer dither, which suits photos and gradients. Either way, draw with the kit's four greys — `INK`, `DARK`, `LIGHT`, `PAPER` — so edges and text land cleanly, and avoid in-between colors, which will band or speckle.

The bundled fonts are Inter Regular 400, SemiBold 600 and ExtraBold 800, plus Inter Display Black 900 for `DISPLAY`. Satori and resvg do no hinting, so crispness comes from quantising the anti-aliased render; changing a bundled font changes the golden frames.

## Golden frames

Every widget has a **golden frame**: the exact PNG and packed bytes the server draws, committed under [`web/test/golden-frames/`](../web/test/golden-frames/). Tests compare against them byte for byte, so a change to a widget that is not intended shows up as a failure.

Regenerate them after an intended change:

```sh
pnpm update-goldens
```

That runs the golden-frame tests with `UPDATE_GOLDENS=1`, which rewrites each frame's three parts (`.png`, `.gray2`, `.bw1`). Add your widget to the set by calling `expectGoldenFrame(name, frame)` from [`web/test/golden-frame.ts`](../web/test/golden-frame.ts) in a test, as the existing suites do (for example [`web/test/golden-frame.test.ts`](../web/test/golden-frame.test.ts) for `hello`). Commit the generated files with the change.

## `hello.tsx`, line by line

```tsx
import type { Widget } from '../types';
import { DARK, DISPLAY, Panel } from './kit';

export const helloWidget: Widget = (_data, size) => {
```

The widget ignores its data and takes only the size.

```tsx
  const narrow = size.width <= 200;
  const short = size.height <= 160;
  const big = narrow || short ? 52 : size.width >= 600 && size.height >= 320 ? 132 : 88;
```

The type size, chosen from the box.

```tsx
  return (
    <Panel label="Paperboy" meta={narrow ? null : 'online'} size={size}>
```

`Panel` draws the black band with the label, and drops the meta text when the panel is too narrow to hold it.

```tsx
      <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: short ? 6 : 14 }}>
        <div style={{ fontFamily: DISPLAY, fontSize: big, fontWeight: 900, lineHeight: 1, letterSpacing: -2 }}>
          hello
        </div>
        <div style={{ fontSize: narrow ? 13 : 18, fontWeight: 600, color: DARK }}>
          {narrow ? 'rendering frames' : 'paperboy is rendering frames'}
        </div>
      </div>
    </Panel>
  );
};
```

A centered column: the big `hello` in the display font, and a caption in `DARK`. That is a complete widget.
