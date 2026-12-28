import {
  isOpenRouterActivity,
  OPENROUTER_ACTIVITY_SOURCE_ID,
  type OpenRouterActivity,
  type OpenRouterModelActivity,
} from '../../sources/openrouter-activity';
import { clamp } from '../../lib/clamp';
import type { Widget, WidgetData, WidgetSize } from '../types';
import { DARK, DISPLAY, ellipsis, EmptyPanel, gutter, INK, LIGHT, Panel } from './kit';

export const OPENROUTER_MODEL_ROWS = 6;

const BODY_PAD_Y = 10;
const HEADLINE = 50;
const FOOTER = 26;

export function openRouterModelsFrom(data: WidgetData): OpenRouterActivity | null {
  const sources = data.sources;
  if (typeof sources !== 'object' || sources === null) {
    return null;
  }
  const value = (sources as Record<string, unknown>)[OPENROUTER_ACTIVITY_SOURCE_ID];
  return isOpenRouterActivity(value) ? value : null;
}

export const openRouterModelsWidget: Widget = (data, size) => {
  const activity = openRouterModelsFrom(data);
  if (activity === null) {
    return <EmptyPanel label="OpenRouter" message="Add a management key" size={size} />;
  }
  const short = size.height <= 160;
  const narrow = size.width <= 200;
  const rowHeight = short || narrow ? 26 : size.height >= 480 ? 58 : 36;
  const showHeadline = !short;
  const showFooter = size.height >= 320 && !narrow;
  const available =
    size.height -
    30 -
    BODY_PAD_Y * 2 -
    (showHeadline ? HEADLINE : 0) -
    (showFooter ? FOOTER : 0);
  const count = clamp(Math.floor(available / rowHeight), 1, OPENROUTER_MODEL_ROWS);
  const rows = activity.models.slice(0, count);
  const top = rows[0]?.spendThisWeek ?? 0;
  const ceiling = maxDaily(rows);
  const showSpark = size.width >= 600;
  const innerWidth = size.width - gutter(size) * 2;

  return (
    <Panel
      label="OpenRouter"
      meta={narrow ? null : short ? `this week ${formatUsd(activity.totalThisWeek)}` : 'this week'}
      size={size}
      padding={`${BODY_PAD_Y}px ${gutter(size)}px`}
    >
      {showHeadline ? (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, height: HEADLINE }}>
          <span
            style={{
              fontFamily: DISPLAY,
              fontWeight: 900,
              fontSize: narrow ? 34 : 44,
              lineHeight: 1,
              letterSpacing: -1.5,
            }}
          >
            {formatUsd(activity.totalThisWeek)}
          </span>
          {narrow ? null : (
            <span style={{ fontSize: 15, color: DARK }}>
              {activity.models.length} models
            </span>
          )}
        </div>
      ) : null}
      {rows.map((model) => (
        <ModelRow
          key={model.model}
          model={model}
          top={top}
          ceiling={ceiling}
          height={rowHeight}
          size={size}
          innerWidth={innerWidth}
          showSpark={showSpark}
        />
      ))}
      {showFooter ? (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            marginTop: 'auto',
            height: FOOTER,
            borderTop: `2px solid ${INK}`,
            fontSize: 13,
            color: DARK,
          }}
        >
          <span>{activity.requests.toLocaleString('en-US')} requests</span>
          <span>{formatUsd(activity.total)} over 30 days</span>
        </div>
      ) : null}
    </Panel>
  );
};

function ModelRow({
  model,
  top,
  ceiling,
  height,
  size,
  innerWidth,
  showSpark,
}: {
  model: OpenRouterModelActivity;
  top: number;
  ceiling: number;
  height: number;
  size: WidgetSize;
  innerWidth: number;
  showSpark: boolean;
}) {
  const narrow = size.width <= 200;
  const roomy = height >= 46;
  const nameWidth = narrow ? innerWidth - 54 : Math.round(innerWidth * (showSpark ? 0.36 : 0.46));
  const fraction = top > 0 ? model.spendThisWeek / top : 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', height, gap: 10, flexShrink: 0 }}>
      <span
        style={{
          ...ellipsis,
          width: nameWidth,
          flexShrink: 0,
          fontSize: narrow ? 13 : roomy ? 18 : 15,
          fontWeight: 600,
        }}
      >
        {shortModel(model.model)}
      </span>
      {narrow ? null : (
        <div style={{ display: 'flex', flexGrow: 1, height: roomy ? 14 : 10, backgroundColor: LIGHT }}>
          <div style={{ display: 'flex', width: `${Math.round(clamp(fraction, 0, 1) * 1000) / 10}%`, backgroundColor: INK }} />
        </div>
      )}
      <span
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          width: narrow ? 44 : 70,
          flexShrink: 0,
          fontSize: narrow ? 13 : roomy ? 19 : 15,
          fontWeight: 800,
        }}
      >
        {narrow ? `$${Math.round(model.spendThisWeek)}` : formatUsd(model.spendThisWeek)}
      </span>
      {showSpark ? (
        <Sparkline daily={model.daily} ceiling={ceiling} width={120} height={Math.min(28, height - 10)} />
      ) : null}
    </div>
  );
}

function Sparkline({
  daily,
  ceiling,
  width,
  height,
}: {
  daily: OpenRouterModelActivity['daily'];
  ceiling: number;
  width: number;
  height: number;
}) {
  if (daily.length === 0) {
    return <div style={{ display: 'flex', width, height }} />;
  }
  const step = daily.length > 1 ? width / (daily.length - 1) : width;
  const scale = ceiling > 0 ? ceiling : 1;
  const baseline = height - 1;
  const coordinates = daily.map((day, index) => ({
    x: round(daily.length > 1 ? index * step : width / 2),
    y: round(baseline - clamp(day.usage / scale, 0, 1) * (height - 4)),
  }));
  const area = `M${coordinates[0]!.x},${baseline} ${coordinates.map((p) => `L${p.x},${p.y}`).join(' ')} L${coordinates[coordinates.length - 1]!.x},${baseline} Z`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} xmlns="http://www.w3.org/2000/svg">
      <path d={area} fill={LIGHT} stroke="none" />
      <polyline
        points={coordinates.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="none"
        stroke={INK}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <line x1={0} y1={baseline} x2={width} y2={baseline} stroke={INK} strokeWidth={1} />
    </svg>
  );
}

function shortModel(model: string): string {
  const slash = model.indexOf('/');
  return slash >= 0 && slash < model.length - 1 ? model.slice(slash + 1) : model;
}

function maxDaily(models: readonly OpenRouterModelActivity[]): number {
  let max = 0;
  for (const model of models) {
    for (const day of model.daily) {
      if (day.usage > max) {
        max = day.usage;
      }
    }
  }
  return max;
}

function formatUsd(value: number): string {
  if (!Number.isFinite(value)) {
    return '$0.00';
  }
  return `$${value.toFixed(2)}`;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
