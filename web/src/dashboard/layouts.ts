/**
 * The layout editor's server module (web/SPEC.md → Dashboard screens → Layout
 * editor, → Layout).
 *
 * The grid maths live in {@link import('./layout-grid')} — pure, and safe to run
 * in the editor's browser canvas — and are re-exported here so the device, the
 * tests and the editor all reach them from one place. This module adds the two
 * things that need the server: saving writes the snapped, non-overlapping
 * instances to the layout the device resolves each poll, so a device showing it
 * picks the edit up on its next poll with no invalidation step; and the preview
 * renders the draft through the real frame renderer ({@link render}) with the
 * same stored widget data a device gets, so the editor's canvas is exactly the
 * panel image — never a browser approximation.
 *
 * Determinism matches the renderer's: no network, no wall clock in the grid
 * maths, and the widget-data read takes `now` explicitly.
 */

import type { Db } from '../db/client';
import { storedWidgetData } from '../frame/inputs';
import {
  createLayout,
  getLayout,
  listLayouts,
  toRenderLayout,
  updateLayout,
  type LayoutRecord,
} from '../layouts';
import type { StoredWidgetInstance } from '../layouts/types';
import {
  WIDGETS,
  render,
  type QuantiseMode,
  type RenderedFrame,
} from '../rendering';
import { parseWidgetSettings } from '../rendering/widget-settings';

import { conflictingIds, snapBox } from './layout-grid';

export {
  GRID_CELL_HEIGHT,
  GRID_CELL_WIDTH,
  GRID_COLUMNS,
  GRID_ROWS,
  boxToCells,
  cellsToBox,
  conflictingIds,
  findFreeSpot,
  moveWidget,
  overlaps,
  placeWidget,
  removeWidget,
  resizeWidget,
  setWidgetSettings,
  snapBox,
} from './layout-grid';
export type { GridCells, PlacementResult } from './layout-grid';

/** The layout id a preview renders under; it never reaches the database. */
export const PREVIEW_LAYOUT_ID = 'preview';

/** A layout the Devices and Settings screens can offer in a picker. */
export interface LayoutOption {
  readonly id: string;
  readonly name: string;
}

/** Every stored layout as a picker option, in a stable order. */
export async function listLayoutOptions(db: Db): Promise<LayoutOption[]> {
  const layouts = await listLayouts(db);
  return layouts.map((layout) => ({ id: layout.id, name: layout.name }));
}

/** The result of saving an edited layout. */
export type SaveLayoutResult =
  | { readonly ok: true; readonly layout: LayoutRecord }
  | {
      readonly ok: false;
      readonly reason: 'overlap';
      readonly conflicts: readonly string[];
    }
  | {
      readonly ok: false;
      readonly reason: 'invalidSettings';
      readonly id: string;
      readonly message: string;
    }
  | { readonly ok: false; readonly reason: 'notFound' };

/**
 * Saves an edited layout's widget instances, snapping every box and refusing the
 * write when a widget's settings are invalid or two instances would overlap — so
 * a stored layout is always a legal grid with typed settings. A device resolves
 * the layout fresh on each poll, so its next poll draws the saved widgets.
 */
export async function saveLayout(
  db: Db,
  layoutId: string,
  widgets: readonly StoredWidgetInstance[],
  now: Date,
): Promise<SaveLayoutResult> {
  const snapped = widgets.map((widget) => {
    const parsed = parseWidgetSettings(widget.type, widget.settings);
    if (!parsed.ok) {
      return { ok: false as const, id: widget.id, message: parsed.message };
    }
    return {
      ok: true as const,
      widget: { ...widget, settings: parsed.settings, box: snapBox(widget.box) },
    };
  });
  const invalid = snapped.find((result) => !result.ok);
  if (invalid !== undefined && !invalid.ok) {
    return {
      ok: false,
      reason: 'invalidSettings',
      id: invalid.id,
      message: invalid.message,
    };
  }
  const normalized = snapped.flatMap((result) =>
    result.ok ? [result.widget] : [],
  );
  const conflicts = conflictingIds(normalized);
  if (conflicts.length > 0) {
    return { ok: false, reason: 'overlap', conflicts };
  }

  const layout = await updateLayout(
    db,
    layoutId,
    { widgets: normalized },
    now,
  );
  if (layout === null) {
    return { ok: false, reason: 'notFound' };
  }
  return { ok: true, layout };
}

/**
 * The live preview: the draft's widgets rendered by the real frame renderer with
 * the stored source, settings and gauge data, so the editor shows the exact
 * panel image a device would get. At 1:1; the editor's 2x view is a zoom of
 * these same pixels.
 */
export async function previewWidgets(
  db: Db,
  widgets: readonly StoredWidgetInstance[],
  now: Date,
): Promise<RenderedFrame> {
  const data = await storedWidgetData(db, now);
  return render(toRenderLayout({ id: PREVIEW_LAYOUT_ID, widgets }), data);
}

/**
 * The 1:1 preview as a base64 PNG, the form an `<img>` can show directly in the
 * editor. It is the same pixels {@link previewWidgets} returns.
 */
export async function previewPng(
  db: Db,
  widgets: readonly StoredWidgetInstance[],
  now: Date,
): Promise<string> {
  const frame = await previewWidgets(db, widgets, now);
  return Buffer.from(frame.png).toString('base64');
}

/** One layout as the editor's index shows it. */
export interface LayoutSummary {
  readonly id: string;
  readonly name: string;
  /** How many widget instances the layout holds. */
  readonly widgetCount: number;
  readonly updatedAt: Date;
}

/**
 * Every layout the editor can open, oldest first. It lists shapes for the index
 * (name, widget count, when it was last edited) rather than whole layouts, so
 * the page does not pull every instance into memory.
 */
export async function listLayoutSummaries(db: Db): Promise<LayoutSummary[]> {
  const layouts = await listLayouts(db);
  return layouts.map((layout) => ({
    id: layout.id,
    name: layout.name,
    widgetCount: layout.widgets.length,
    updatedAt: layout.updatedAt,
  }));
}

/** One layout as the editor reads it, or null when there is none with that id. */
export async function getLayoutForEditor(
  db: Db,
  id: string,
): Promise<LayoutRecord | null> {
  return getLayout(db, id);
}

/** Creates an empty layout for the owner to fill in the editor. */
export async function createLayoutForEditor(
  db: Db,
  name: string,
  now: Date,
): Promise<LayoutRecord> {
  return createLayout(db, { name, widgets: [] }, now);
}

/** Renames a layout; false when there is none with that id. */
export async function renameLayoutForEditor(
  db: Db,
  id: string,
  name: string,
  now: Date,
): Promise<boolean> {
  const updated = await updateLayout(db, id, { name }, now);
  return updated !== null;
}

/** One choice in a structured widget-settings dropdown. */
export interface WidgetSettingChoice {
  /** The stored value; the empty string means "leave unset". */
  readonly value: string;
  /** What the editor shows for this choice. */
  readonly label: string;
}

/** A structured dropdown control for one per-widget setting. */
export interface WidgetSettingSelectField {
  readonly kind: 'select';
  /** The key stored in the instance's `settings` object. */
  readonly name: string;
  readonly label: string;
  readonly help?: string;
  readonly choices: readonly WidgetSettingChoice[];
  /** The value shown when the setting has not been stored yet. */
  readonly defaultValue?: string;
}

/** A structured checkbox control for one boolean per-widget setting. */
export interface WidgetSettingCheckboxField {
  readonly kind: 'checkbox';
  /** The key stored in the instance's `settings` object. */
  readonly name: string;
  readonly label: string;
  readonly help?: string;
  /** The checked state when the setting has not been stored yet. */
  readonly defaultValue: boolean;
}

/** A structured control the editor renders for one per-widget setting. */
export type WidgetSettingField =
  | WidgetSettingSelectField
  | WidgetSettingCheckboxField;

/** A widget type the owner can add to a layout, from the registry. */
export interface WidgetOption {
  /** The registry key stored on the instance, e.g. `weather`. */
  readonly type: string;
  /** A short human label for the add menu. */
  readonly label: string;
  /** How many grid columns a fresh instance takes. */
  readonly defaultCols: number;
  /** How many grid rows a fresh instance takes. */
  readonly defaultRows: number;
  /** How a fresh instance should be quantised, when not the plain default. */
  readonly defaultQuantise?: QuantiseMode;
  /** Structured controls for this widget's per-instance settings. */
  readonly settingsFields: readonly WidgetSettingField[];
  /** What to show when the widget has no per-instance options. */
  readonly settingsHelp: string;
}

/** The source selector shared by the gauge and its sparkline. */
const GAUGE_SOURCE_FIELD: WidgetSettingSelectField = {
  kind: 'select',
  name: 'provider',
  label: 'Source',
  help: 'Pin this widget to one provider, or leave it on Auto to follow all available gauges.',
  choices: [
    { value: '', label: 'Auto (all sources)' },
    { value: 'openrouter', label: 'OpenRouter' },
    { value: 'anthropic', label: 'Claude' },
    { value: 'grok', label: 'Grok' },
  ],
};

/** The display choices shared by every Weather widget instance. */
const WEATHER_SETTING_FIELDS: readonly WidgetSettingField[] = [
  {
    kind: 'checkbox',
    name: 'showLocation',
    label: 'Show location',
    defaultValue: true,
  },
  {
    kind: 'checkbox',
    name: 'showIcon',
    label: 'Show condition icon',
    defaultValue: true,
  },
  {
    kind: 'checkbox',
    name: 'showCondition',
    label: 'Show condition text',
    defaultValue: true,
  },
  {
    kind: 'checkbox',
    name: 'showTemperature',
    label: 'Show current temperature',
    defaultValue: true,
  },
  {
    kind: 'checkbox',
    name: 'showHighLow',
    label: 'Show high / low',
    defaultValue: true,
  },
  {
    kind: 'checkbox',
    name: 'showPrecipitation',
    label: 'Show precipitation chart',
    defaultValue: true,
  },
  {
    kind: 'select',
    name: 'precipitationStyle',
    label: 'Precipitation chart style',
    help: 'Used when the precipitation chart is shown.',
    choices: [
      { value: 'curve', label: 'Curve' },
      { value: 'bars', label: 'Bars' },
      { value: 'line', label: 'Line' },
    ],
    defaultValue: 'curve',
  },
];

/**
 * Add-menu and settings metadata for each registered widget type. Kept beside
 * the editor because it is presentational: every {@link WIDGETS} key gets an
 * entry, and a new widget appears here as soon as it is registered, with a
 * derived label and a two-by-one default until this table names it.
 */
const WIDGET_METADATA: Readonly<
  Record<
    string,
    {
      readonly label: string;
      readonly cols: number;
      readonly rows: number;
      readonly quantise?: QuantiseMode;
      readonly settingsFields?: readonly WidgetSettingField[];
      readonly settingsHelp: string;
    }
  >
> = {
  hello: {
    label: 'Hello',
    cols: 2,
    rows: 1,
    settingsHelp: 'This is the built-in test widget. It has no settings.',
  },
  calendar: {
    label: 'Calendar',
    cols: 2,
    rows: 3,
    settingsHelp:
      'Calendar feeds are configured with PAPERBOY_ICS_URLS. There are no per-widget options yet.',
  },
  weather: {
    label: 'Weather',
    cols: 4,
    rows: 3,
    settingsFields: WEATHER_SETTING_FIELDS,
    settingsHelp:
      'Choose which parts of the forecast this widget shows. Location and units are set on the Settings page.',
  },
  'ai-usage': {
    label: 'AI usage',
    cols: 4,
    rows: 3,
    settingsHelp:
      'Anthropic weekly and 5-hour limits, OpenRouter and Grok spend today, this week and this month, and balances. No per-widget options.',
  },
  gauge: {
    label: 'Gauge',
    cols: 4,
    rows: 2,
    settingsFields: [GAUGE_SOURCE_FIELD],
    settingsHelp:
      'Choose which provider’s readings this gauge shows, so two gauges can show different sources.',
  },
  'gauge-sparkline': {
    label: 'Gauge sparkline',
    cols: 4,
    rows: 1,
    quantise: 'dither',
    settingsFields: [GAUGE_SOURCE_FIELD],
    settingsHelp:
      'Choose which provider’s weekly drain this sparkline plots.',
  },
  'openrouter-models': {
    label: 'OpenRouter models',
    cols: 4,
    rows: 3,
    settingsHelp:
      'Spend data comes from the OpenRouter activity source. This widget has no per-widget options.',
  },
};

/** Every widget type the owner can add, in registry order. */
export function widgetOptions(): readonly WidgetOption[] {
  return Object.keys(WIDGETS).map((type) => {
    const meta = WIDGET_METADATA[type];
    const option: WidgetOption = {
      type,
      label: meta?.label ?? humanise(type),
      defaultCols: meta?.cols ?? 2,
      defaultRows: meta?.rows ?? 1,
      settingsFields: meta?.settingsFields ?? [],
      settingsHelp:
        meta?.settingsHelp ?? 'This widget has no per-widget settings.',
    };
    return meta?.quantise === undefined
      ? option
      : { ...option, defaultQuantise: meta.quantise };
  });
}

/** `gauge-sparkline` → `Gauge sparkline`, a fallback label. */
function humanise(type: string): string {
  const words = type.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
