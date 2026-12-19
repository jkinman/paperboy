/**
 * The OpenRouter per-model widget (web/SPEC.md → v1 sources and widgets →
 * AI gauges; ticket #85).
 *
 * The top models by this week's spend, one row each: the model's name, its
 * share of the week, its spend and a small daily sparkline, over a total line.
 * It is a pure `(data, size) → JSX` function of the stored
 * {@link import('../../sources/openrouter-activity').OpenRouterActivity}; it
 * never fetches and never reads the clock, so the same value renders the same
 * pixels.
 *
 * With no activity stored — before the first fetch, or with no management key —
 * it shows "Add a management key" and never an error, matching the ticket.
 */

import {
  isOpenRouterActivity,
  OPENROUTER_ACTIVITY_SOURCE_ID,
  type OpenRouterActivity,
  type OpenRouterModelActivity,
} from '../../sources/openrouter-activity';
import { clamp } from '../../lib/clamp';
import type { Widget, WidgetData } from '../types';

/** The muted gray the 4-gray panel resolves to level 1, not level 3. */
const MUTED = '#4a4a4a';

/** How many models the widget lists; the rest are folded into the total line. */
export const OPENROUTER_MODEL_ROWS = 6;

/** The row height that fits six rows and the total line on the panel. */
const ROW_HEIGHT = 54;

/** Reads the stored activity out of the frame's widget data, or null. */
export function openRouterModelsFrom(data: WidgetData): OpenRouterActivity | null {
  const sources = data.sources;
  if (typeof sources !== 'object' || sources === null) {
    return null;
  }
  const value = (sources as Record<string, unknown>)[OPENROUTER_ACTIVITY_SOURCE_ID];
  return isOpenRouterActivity(value) ? value : null;
}

/** The table: this week's top models, each with a share, spend and sparkline. */
export const openRouterModelsWidget: Widget = (data) => {
  const activity = openRouterModelsFrom(data);
  if (activity === null) {
    return <Placeholder />;
  }
  const rows = activity.models.slice(0, OPENROUTER_MODEL_ROWS);
  const ceiling = maxDaily(rows);

  return (
    <div style={frame}>
      <div style={titleRow}>
        <div style={{ fontSize: 28, fontWeight: 600 }}>OpenRouter · models</div>
        <div style={{ fontSize: 21, color: MUTED }}>
          this week · {formatUsd(activity.totalThisWeek)}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={headerRow}>
          <div style={{ flexGrow: 1 }} />
          <div style={{ width: 72, textAlign: 'right' }}>share</div>
          <div style={{ width: 104, textAlign: 'right' }}>spend</div>
          <div style={{ width: 156, textAlign: 'right' }}>daily</div>
        </div>
        {rows.map((model) => (
          <ModelRow key={model.model} model={model} ceiling={ceiling} />
        ))}
      </div>

      <div style={totalRow}>
        <div style={{ fontSize: 23, fontWeight: 600 }}>
          Total {formatUsd(activity.totalThisWeek)} this week
        </div>
        <div style={{ fontSize: 20, color: MUTED }}>
          {activity.models.length} models · {formatUsd(activity.total)} over 30 days
        </div>
      </div>
    </div>
  );
};

/** One model: name, share, this week's spend and its daily sparkline. */
function ModelRow({
  model,
  ceiling,
}: {
  model: OpenRouterModelActivity;
  ceiling: number;
}) {
  return (
    <div style={row}>
      <div style={{ flexGrow: 1, fontSize: 22 }}>{model.model}</div>
      <div style={{ width: 72, textAlign: 'right', fontSize: 22 }}>
        {percent(model.share)}%
      </div>
      <div style={{ width: 104, textAlign: 'right', fontSize: 22, fontWeight: 600 }}>
        {formatUsd(model.spendThisWeek)}
      </div>
      <div style={{ width: 156, display: 'flex', justifyContent: 'flex-end' }}>
        <Sparkline daily={model.daily} ceiling={ceiling} width={148} height={30} />
      </div>
    </div>
  );
}

/** The line chart: a model's daily spend over the window, oldest first. */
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
  const points = daily
    .map((day, index) => {
      const x = daily.length > 1 ? index * step : width / 2;
      const y = baseline - clamp(day.usage / scale, 0, 1) * (height - 4);
      return `${round(x)},${round(y)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <line
        x1={0}
        y1={baseline}
        x2={width}
        y2={baseline}
        stroke="#000000"
        strokeWidth={1}
      />
      <polyline points={points} fill="none" stroke="#000000" strokeWidth={2} />
    </svg>
  );
}

/** The largest single day across the listed models, so sparks share a scale. */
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

/** `0.1234` → `12%`, a model's share of this week's spend. */
function percent(share: number): number {
  return Math.round(clamp(share, 0, 1) * 100);
}

/** `12.3` → `$12.30`. */
function formatUsd(value: number): string {
  if (!Number.isFinite(value)) {
    return '$0.00';
  }
  return `$${value.toFixed(2)}`;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function Placeholder() {
  return (
    <div style={{ ...frame, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
      <div style={{ fontSize: 40, fontWeight: 600 }}>OpenRouter</div>
      <div style={{ fontSize: 24, color: MUTED }}>Add a management key</div>
    </div>
  );
}

const frame = {
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  boxSizing: 'border-box',
  padding: '24px',
  color: '#000000',
} as const;

const titleRow = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  paddingBottom: 8,
} as const;

const headerRow = {
  display: 'flex',
  alignItems: 'center',
  height: 26,
  fontSize: 18,
  color: MUTED,
} as const;

const row = {
  display: 'flex',
  alignItems: 'center',
  height: ROW_HEIGHT,
} as const;

const totalRow = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  marginTop: 'auto',
  borderTop: '2px solid #000000',
  paddingTop: 10,
} as const;
