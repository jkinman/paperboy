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
export const GAUGE_PROVIDERS = ['openrouter', 'anthropic'] as const;

/** A provider id as stored on a gauge reading. */
export type GaugeProvider = (typeof GAUGE_PROVIDERS)[number];

/** The settings a gauge widget (or its sparkline) accepts. */
export const gaugeSettingsSchema = z.strictObject({
  provider: z.enum(GAUGE_PROVIDERS).optional(),
});

export type GaugeSettings = z.infer<typeof gaugeSettingsSchema>;

/** No options yet: empty objects only. */
const noSettingsSchema = z.strictObject({});

/** The one schema per registered widget type. */
export const WIDGET_SETTINGS_SCHEMAS: Readonly<
  Record<string, z.ZodType<Record<string, unknown>>>
> = {
  hello: noSettingsSchema,
  calendar: noSettingsSchema,
  weather: noSettingsSchema,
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
