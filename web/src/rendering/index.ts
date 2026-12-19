/**
 * The frame renderer: the public entry point widgets, the dashboard preview and
 * the frame service all use.
 *
 * `render(layout, widgetData, options) → { png, gray2, bw1 }`
 */

export { render } from './render';
export { Badge } from './badge';
export { helloLayout } from './layouts/hello';
export { gaugesLayout } from './layouts/gauges';
export { weatherLayout } from './layouts/weather';
export { openRouterModelsLayout } from './layouts/openrouter-models';
export {
  formatInstant,
  gaugeSparklineWidget,
  gaugeWidget,
  gaugesFrom,
  percentLeft,
  primaryGauge,
  projectionLine,
  secondaryGauge,
} from './widgets/gauge';
export { helloWidget } from './widgets/hello';
export {
  openRouterModelsFrom,
  openRouterModelsWidget,
} from './widgets/openrouter-models';
export { calendarWidget } from './widgets/calendar';
export {
  weatherConditionsWidget,
  weatherFrom,
  weatherPrecipitationWidget,
  weatherWidget,
} from './widgets/weather';
export { WIDGETS, widgetFor } from './widgets';
export { FONT_FAMILY, loadFonts } from './fonts';
export type {
  Layout,
  QuantiseMode,
  RenderOptions,
  RenderedFrame,
  Widget,
  WidgetBox,
  WidgetData,
  WidgetInstance,
  WidgetSize,
} from './types';
export type { BadgeMode } from './badge';
