/**
 * Per-widget settings schemas (web/SPEC.md → Dashboard screens → Layout editor).
 *
 * Every widget type has an explicit schema here, even when it accepts no
 * options. The editor renders controls from the matching field descriptors
 * (see `dashboard/layouts.ts`), saving and rendering validate against these
 * schemas, and unknown keys are rejected rather than silently stored. That
 * keeps per-instance settings typed and predictable instead of an open JSON
 * blob.
 */

import { z } from 'zod';

/** The providers a gauge widget can be pinned to. */
export const GAUGE_PROVIDERS = ['openrouter', 'anthropic', 'grok'] as const;

/** A provider id as stored on a gauge reading. */
export type GaugeProvider = (typeof GAUGE_PROVIDERS)[number];

/** The settings a gauge widget (or its sparkline) accepts. */
export const gaugeSettingsSchema = z.strictObject({
  provider: z.enum(GAUGE_PROVIDERS).optional(),
});

export type GaugeSettings = z.infer<typeof gaugeSettingsSchema>;

/** The precipitation chart styles the Weather widget can draw. */
export const PRECIPITATION_STYLES = ['curve', 'bars', 'line'] as const;

export type PrecipitationStyle = (typeof PRECIPITATION_STYLES)[number];

/** The parts of the forecast a Weather widget can show or hide. */
export const weatherSettingsSchema = z.strictObject({
  showLocation: z.boolean().optional(),
  showIcon: z.boolean().optional(),
  showCondition: z.boolean().optional(),
  showTemperature: z.boolean().optional(),
  showHighLow: z.boolean().optional(),
  showPrecipitation: z.boolean().optional(),
  precipitationStyle: z.enum(PRECIPITATION_STYLES).optional(),
});

export type WeatherSettings = z.infer<typeof weatherSettingsSchema>;

/** The complete Weather display choices after defaults are filled in. */
export type ResolvedWeatherSettings = Readonly<
  Required<WeatherSettings>
>;

/** What a Weather widget shows when it has no stored settings. */
export const DEFAULT_WEATHER_SETTINGS: ResolvedWeatherSettings = {
  showLocation: true,
  showIcon: true,
  showCondition: true,
  showTemperature: true,
  showHighLow: true,
  showPrecipitation: true,
  precipitationStyle: 'curve',
};

/** No options yet: empty objects only. */
const noSettingsSchema = z.strictObject({});

/** The one schema per registered widget type. */
export const WIDGET_SETTINGS_SCHEMAS: Readonly<
  Record<string, z.ZodType<Record<string, unknown>>>
> = {
  hello: noSettingsSchema,
  calendar: noSettingsSchema,
  weather: weatherSettingsSchema,
  'ai-usage': noSettingsSchema,
  gauge: gaugeSettingsSchema,
  'gauge-sparkline': gaugeSettingsSchema,
  'openrouter-models': noSettingsSchema,
};

/** The normalized settings, or a human-readable reason they were refused. */
export type ParsedWidgetSettings =
  | { readonly ok: true; readonly settings: Readonly<Record<string, unknown>> | undefined }
  | { readonly ok: false; readonly message: string };

/**
 * Validates one instance's settings for its widget type. An empty object is
 * normalized to `undefined`, so "no settings" has one representation.
 */
export function parseWidgetSettings(
  type: string,
  raw: unknown,
): ParsedWidgetSettings {
  const schema = WIDGET_SETTINGS_SCHEMAS[type];
  if (schema === undefined) {
    return { ok: false, message: `unknown widget type “${type}”` };
  }
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    return {
      ok: false,
      message: `${path}${issue?.message ?? 'invalid settings'}`,
    };
  }
  return {
    ok: true,
    settings: Object.keys(parsed.data).length === 0 ? undefined : parsed.data,
  };
}

/**
 * The gauge settings a rendered instance carries. Stored settings are already
 * validated on save; invalid legacy data falls back to Auto instead of breaking
 * the whole frame.
 */
export function readGaugeSettings(
  raw: Readonly<Record<string, unknown>> | undefined,
): GaugeSettings {
  const parsed = gaugeSettingsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : {};
}

/**
 * The weather display choices a rendered instance carries, with defaults filled
 * in. Stored settings are already validated on save; invalid legacy data falls
 * back to the defaults instead of breaking the whole frame.
 */
export function readWeatherSettings(
  raw: Readonly<Record<string, unknown>> | undefined,
): ResolvedWeatherSettings {
  const parsed = weatherSettingsSchema.safeParse(raw ?? {});
  return parsed.success
    ? { ...DEFAULT_WEATHER_SETTINGS, ...parsed.data }
    : DEFAULT_WEATHER_SETTINGS;
}
