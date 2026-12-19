/**
 * The widget registry: the names a stored layout uses to refer to widgets.
 *
 * A layout in the database names its widgets by `type` (see
 * {@link import('../layouts/types').StoredWidgetInstance}); this is the one
 * place that maps a type back to the pure `(data, size) → JSX` component that
 * renders it. Adding a widget means adding one entry here.
 */

import type { Widget } from '../types';
import { aiUsageWidget } from './ai-usage';
import { calendarWidget } from './calendar';
import { gaugeSparklineWidget, gaugeWidget } from './gauge';
import { helloWidget } from './hello';
import { openRouterModelsWidget } from './openrouter-models';
import { weatherQuantiseRegions, weatherWidget } from './weather';

/** Every widget type v1 can render, keyed by the name stored on a layout. */
export const WIDGETS: Readonly<Record<string, Widget>> = {
  hello: helloWidget,
  calendar: calendarWidget,
  weather: weatherWidget,
  'ai-usage': aiUsageWidget,
  gauge: gaugeWidget,
  'gauge-sparkline': gaugeSparklineWidget,
  'openrouter-models': openRouterModelsWidget,
};

/** The widget for a stored `type`, or null when no widget is registered. */
export function widgetFor(type: string): Widget | null {
  return WIDGETS[type] ?? null;
}

/**
 * Widget-specific quantise regions for a registered `type`, or null when the
 * widget uses the instance-level `quantise` mode. The Weather widget uses this
 * to keep its text crisp while dithering only its chart.
 */
export function widgetQuantiseRegions(
  type: string,
  box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  settings: Readonly<Record<string, unknown>> | undefined,
) {
  return type === 'weather' ? weatherQuantiseRegions(box, settings) : null;
}
