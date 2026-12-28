import { z } from 'zod';

import { normaliseTodoUrl } from '../todo';

export const GAUGE_PROVIDERS = ['openrouter', 'anthropic', 'grok'] as const;

export type GaugeProvider = (typeof GAUGE_PROVIDERS)[number];

export const gaugeSettingsSchema = z.strictObject({
  provider: z.enum(GAUGE_PROVIDERS).optional(),
});

export type GaugeSettings = z.infer<typeof gaugeSettingsSchema>;

export const PRECIPITATION_STYLES = ['curve', 'bars', 'line'] as const;

export type PrecipitationStyle = (typeof PRECIPITATION_STYLES)[number];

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

export const todoSettingsSchema = z.strictObject({
  url: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || normaliseTodoUrl(value) !== null,
      "That isn't a Google Doc or Sheet link. Paste the link from the browser's address bar or from Share → Copy link.",
    )
    .optional(),
});

export type TodoSettings = z.infer<typeof todoSettingsSchema>;

export type ResolvedWeatherSettings = Readonly<
  Required<WeatherSettings>
>;

export const DEFAULT_WEATHER_SETTINGS: ResolvedWeatherSettings = {
  showLocation: true,
  showIcon: true,
  showCondition: true,
  showTemperature: true,
  showHighLow: true,
  showPrecipitation: true,
  precipitationStyle: 'curve',
};

const noSettingsSchema = z.strictObject({});

export const WIDGET_SETTINGS_SCHEMAS: Readonly<
  Record<string, z.ZodType<Record<string, unknown>>>
> = {
  hello: noSettingsSchema,
  calendar: noSettingsSchema,
  weather: weatherSettingsSchema,
  'ai-usage': noSettingsSchema,
  gauge: gaugeSettingsSchema,
  'openrouter-models': noSettingsSchema,
  todo: todoSettingsSchema,
};

export type ParsedWidgetSettings =
  | { readonly ok: true; readonly settings: Readonly<Record<string, unknown>> | undefined }
  | {
      readonly ok: false;
      readonly message: string;
      readonly field: string | null;
      readonly reason: string;
    };

export function parseWidgetSettings(
  type: string,
  raw: unknown,
): ParsedWidgetSettings {
  const schema = WIDGET_SETTINGS_SCHEMAS[type];
  if (schema === undefined) {
    const reason = `unknown widget type “${type}”`;
    return { ok: false, message: reason, field: null, reason };
  }
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.length ? issue.path.join('.') : null;
    const reason = issue?.message ?? 'invalid settings';
    return {
      ok: false,
      message: field === null ? reason : `${field}: ${reason}`,
      field,
      reason,
    };
  }
  return {
    ok: true,
    settings: Object.keys(parsed.data).length === 0 ? undefined : parsed.data,
  };
}

export function readGaugeSettings(
  raw: Readonly<Record<string, unknown>> | undefined,
): GaugeSettings {
  const parsed = gaugeSettingsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : {};
}

export function readWeatherSettings(
  raw: Readonly<Record<string, unknown>> | undefined,
): ResolvedWeatherSettings {
  const parsed = weatherSettingsSchema.safeParse(raw ?? {});
  return parsed.success
    ? { ...DEFAULT_WEATHER_SETTINGS, ...parsed.data }
    : DEFAULT_WEATHER_SETTINGS;
}
