import type { Db } from '../db/client';
import { storedWidgetData } from '../frame/inputs';
import {
  WIDGETS,
  render,
  type QuantiseMode,
  type RenderedFrame,
} from '../rendering';
import { parseWidgetSettings } from '../rendering/widget-settings';

import { conflictingIds, snapBox } from './grid';
import {
  createLayout,
  getLayout,
  listLayouts,
  toRenderLayout,
  updateLayout,
  type LayoutRecord,
} from './store';
import type { StoredWidgetInstance } from './types';

export const PREVIEW_LAYOUT_ID = 'preview';

export interface LayoutOption {
  readonly id: string;
  readonly name: string;
}

export async function listLayoutOptions(db: Db): Promise<LayoutOption[]> {
  const layouts = await listLayouts(db);
  return layouts.map((layout) => ({ id: layout.id, name: layout.name }));
}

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
      readonly field: string | null;
      readonly message: string;
    }
  | { readonly ok: false; readonly reason: 'notFound' };

export async function saveLayout(
  db: Db,
  layoutId: string,
  widgets: readonly StoredWidgetInstance[],
  now: Date,
): Promise<SaveLayoutResult> {
  const snapped = widgets.map((widget) => {
    const parsed = parseWidgetSettings(widget.type, widget.settings);
    if (!parsed.ok) {
      return {
        ok: false as const,
        id: widget.id,
        field: parsed.field,
        message: parsed.reason,
      };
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
      field: invalid.field,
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

export async function previewWidgets(
  db: Db,
  widgets: readonly StoredWidgetInstance[],
  now: Date,
): Promise<RenderedFrame> {
  const data = await storedWidgetData(db, now);
  return render(toRenderLayout({ id: PREVIEW_LAYOUT_ID, widgets }), data);
}

export async function previewPng(
  db: Db,
  widgets: readonly StoredWidgetInstance[],
  now: Date,
): Promise<string> {
  const frame = await previewWidgets(db, widgets, now);
  return Buffer.from(frame.png).toString('base64');
}

export interface LayoutSummary {
  readonly id: string;
  readonly name: string;
  readonly widgetCount: number;
  readonly updatedAt: Date;
}

export async function listLayoutSummaries(db: Db): Promise<LayoutSummary[]> {
  const layouts = await listLayouts(db);
  return layouts.map((layout) => ({
    id: layout.id,
    name: layout.name,
    widgetCount: layout.widgets.length,
    updatedAt: layout.updatedAt,
  }));
}

export async function getLayoutForEditor(
  db: Db,
  id: string,
): Promise<LayoutRecord | null> {
  return getLayout(db, id);
}

export async function createLayoutForEditor(
  db: Db,
  name: string,
  now: Date,
): Promise<LayoutRecord> {
  return createLayout(db, { name, widgets: [] }, now);
}

export async function renameLayoutForEditor(
  db: Db,
  id: string,
  name: string,
  now: Date,
): Promise<boolean> {
  const updated = await updateLayout(db, id, { name }, now);
  return updated !== null;
}

export interface WidgetSettingChoice {
  readonly value: string;
  readonly label: string;
}

export interface WidgetSettingSelectField {
  readonly kind: 'select';
  readonly name: string;
  readonly label: string;
  readonly help?: string;
  readonly choices: readonly WidgetSettingChoice[];
  readonly defaultValue?: string;
}

export interface WidgetSettingCheckboxField {
  readonly kind: 'checkbox';
  readonly name: string;
  readonly label: string;
  readonly help?: string;
  readonly defaultValue: boolean;
}

export interface WidgetSettingTextField {
  readonly kind: 'text';
  readonly name: string;
  readonly label: string;
  readonly help?: string;
  readonly placeholder?: string;
  readonly defaultValue?: string;
}

export type WidgetSettingField =
  | WidgetSettingSelectField
  | WidgetSettingCheckboxField
  | WidgetSettingTextField;

export interface WidgetOption {
  readonly type: string;
  readonly label: string;
  readonly defaultCols: number;
  readonly defaultRows: number;
  readonly defaultQuantise?: QuantiseMode;
  readonly settingsFields: readonly WidgetSettingField[];
  readonly settingsHelp: string;
}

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

const TODO_URL_FIELD: WidgetSettingTextField = {
  kind: 'text',
  name: 'url',
  label: 'Google Doc or Sheet link',
  placeholder: 'https://docs.google.com/document/d/…',
  help: "The document must be shared as 'Anyone with the link → Viewer' (Share → General access) so paperboy can read it.",
};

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
  'openrouter-models': {
    label: 'OpenRouter models',
    cols: 4,
    rows: 3,
    settingsHelp:
      'Spend data comes from the OpenRouter activity source. This widget has no per-widget options.',
  },
  todo: {
    label: 'Document summary',
    cols: 4,
    rows: 3,
    settingsFields: [TODO_URL_FIELD],
    settingsHelp:
      'Summarises a Google Doc or Sheet into what needs doing. Updates every 10 minutes.',
  },
};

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

function humanise(type: string): string {
  const words = type.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
