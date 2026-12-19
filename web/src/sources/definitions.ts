import { calendarSource } from '../calendar';
import { claudeCodeSource } from './claude-code';
import { grokSource } from './grok';
import { openRouterActivitySource } from './openrouter-activity';
import { openRouterSpendSource } from './openrouter-spend';
import { createSourceRegistry } from './registry';
import { openRouterSource } from './openrouter';
import { weatherSource } from './weather';

export const appSources = createSourceRegistry([
  weatherSource,
  calendarSource,
  claudeCodeSource,
  openRouterSource,
  openRouterActivitySource,
  openRouterSpendSource,
  grokSource,
]);
