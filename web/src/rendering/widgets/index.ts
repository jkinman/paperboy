import type { Widget } from '../types';
import { aiUsageWidget } from './ai-usage';
import { calendarWidget } from './calendar';
import { gaugeWidget } from './gauge';
import { helloWidget } from './hello';
import { openRouterModelsWidget } from './openrouter-models';
import { todoWidget } from './todo';
import { weatherQuantiseRegions, weatherWidget } from './weather';

export const WIDGETS: Readonly<Record<string, Widget>> = {
  hello: helloWidget,
  calendar: calendarWidget,
  weather: weatherWidget,
  'ai-usage': aiUsageWidget,
  gauge: gaugeWidget,
  'openrouter-models': openRouterModelsWidget,
  todo: todoWidget,
};

export function widgetFor(type: string): Widget | null {
  return WIDGETS[type] ?? null;
}

export function widgetQuantiseRegions(
  type: string,
  box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  settings: Readonly<Record<string, unknown>> | undefined,
) {
  return type === 'weather' ? weatherQuantiseRegions(box, settings) : null;
}
