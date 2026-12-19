import { calendarSource } from '../calendar';
import { claudeCodeSource } from './claude-code';
import { openRouterActivitySource } from './openrouter-activity';
import { createSourceRegistry } from './registry';
import { openRouterSource } from './openrouter';
import { weatherSource } from './weather';

export const appSources = createSourceRegistry([
  weatherSource,
  calendarSource,
  claudeCodeSource,
  openRouterSource,
  openRouterActivitySource,
]);
