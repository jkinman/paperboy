/**
 * The AI gauge widget (web/SPEC.md → v1 sources and widgets → AI gauges;
 * ticket #24).
 *
 * A "digital gas gauge": each gauge's **remaining**, never its usage. The main
 * gauge is the provider's weekly allowance (or a balance), shown as a big
 * remaining figure over a bar, with the projection line — `empty Thu 14:00 ·
 * reset Fri 09:00` — in a warning style when empty is projected before the
 * reset. A shorter window (Claude's 5-hour limit) is a smaller secondary gauge
 * beside it. The drain is its own widget ({@link gaugeSparklineWidget}) so the
 * layout can mark it `dither` while the figures stay `threshold`, as web/SPEC.md
 * → Frame renderer requires.
 *
 * It is a pure `(data, size) → JSX` function of the gauges, this week's
 * readings and the Settings timezone: it never fetches and never reads the
 * clock, so the same data renders the same pixels.
 */

import { gaugeIdOf } from '../../gauges';
import type { Gauge, Reading } from '../../gauges';
import { clamp } from '../../lib/clamp';
import { readGaugeSettings } from '../widget-settings';
import type { Widget, WidgetData, WidgetSize } from '../types';

/** The muted gray the 4-gray panel resolves to level 1, not level 3. */
const MUTED = '#4a4a4a';

/** The bar's empty track. */
const TRACK = '#d0d0d0';

/** How a provider's id is written on the panel. */
const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  openrouter: 'OpenRouter',
  anthropic: 'Anthropic',
  grok: 'Grok',
};

/** The gauges a frame carries, in the order the widget shows them. */
export function gaugesFrom(data: WidgetData): Gauge[] {
  const gauges = (data as Record<string, unknown>).gauges;
  if (!Array.isArray(gauges)) {
    return [];
  }
  return gauges
    .filter(isGauge)
    .sort((a, b) => rankOf(a) - rankOf(b) || a.id.localeCompare(b.id));
}

/** The main gauge: the biggest window, or the first when there is none. */
export function primaryGauge(gauges: readonly Gauge[]): Gauge | null {
  return gauges.length === 0 ? null : gauges[0]!;
}

/**
 * The secondary gauge: the smaller gauge beside the main one. A balance always
 * gets this slot when one exists (story 55) — otherwise, with a weekly allowance
 * and a short window both present, the balance would never be drawn. With no
 * balance to show, it is the shortest window, as before.
 */
export function secondaryGauge(gauges: readonly Gauge[]): Gauge | null {
  const primary = primaryGauge(gauges);
  if (primary === null) {
    return null;
  }
  const others = gauges.filter((gauge) => gauge.id !== primary.id);
  const balance = others.find((gauge) => gauge.window === 'balance');
  if (balance !== undefined) {
    return balance;
  }
  const shorter = others.filter((gauge) => rankOf(gauge) > rankOf(primary));
  return shorter.length === 0 ? null : shorter[shorter.length - 1]!;
}

/** The gauges this instance shows: all, or just the selected provider's. */
function gaugesForInstance(
  data: WidgetData,
  settings: Readonly<Record<string, unknown>> | undefined,
): Gauge[] {
  const gauges = gaugesFrom(data);
  const provider = readGaugeSettings(settings).provider;
  return provider === undefined
    ? gauges
    : gauges.filter((gauge) => gauge.provider === provider);
}

/** The words and bars: the main gauge, and a shorter window beside it. */
export const gaugeWidget: Widget = (data, size, settings) => {
  const gauges = gaugesForInstance(data, settings);
  const primary = primaryGauge(gauges);
  if (primary === null) {
    return <Placeholder />;
  }
  const timezone = timezoneFrom(data);
  const secondary = secondaryGauge(gauges);
  // A one-grid-row box (160 px) is shorter than the regular figures and bar;
  // fall back to a compact scale so the content stays inside its cell instead
  // of spilling over the widget below it.
  const compact = size.height < COMPACT_BELOW;
  if (secondary === null) {
    return (
      <div style={compact ? compactFrame : frame}>
        <MainGauge gauge={primary} timezone={timezone} compact={compact} />
      </div>
    );
  }
  return (
    <div
      style={{
        ...(compact ? compactFrame : frame),
        flexDirection: 'row',
        gap: compact ? 28 : 36,
      }}
    >
      <div style={primaryColumn}>
        <MainGauge gauge={primary} timezone={timezone} compact={compact} />
      </div>
      <div style={secondaryColumn}>
        <SecondaryGauge gauge={secondary} timezone={timezone} compact={compact} />
      </div>
    </div>
  );
};

/** The main gauge: label, a big remaining figure, its bar, the projection line. */
function MainGauge({
  gauge,
  timezone,
  compact,
}: {
  gauge: Gauge;
  timezone: string;
  compact: boolean;
}) {
  const percent = percentLeft(gauge);
  return (
    <div style={{ ...block, gap: compact ? 4 : 14 }}>
      <div style={titleRow}>
        <div style={{ fontSize: compact ? 22 : 30, fontWeight: 600 }}>
          {gaugeTitle(gauge)}
        </div>
        <div style={{ fontSize: compact ? 18 : 26, color: MUTED }}>
          {percent}% left
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: compact ? 8 : 12 }}>
        <div
          style={{
            fontSize: compact ? 42 : 66,
            fontWeight: 600,
            lineHeight: 1,
          }}
        >
          {formatAmount(gauge.remaining)}
        </div>
        <div style={{ fontSize: compact ? 18 : 26, color: MUTED }}>
          of {formatAmount(gauge.capacity)}
        </div>
      </div>
      <Bar fraction={percent / 100} height={compact ? 16 : 26} />
      <ProjectionLine
        text={projectionLine(gauge, timezone)}
        warning={gauge.warning}
        fontSize={compact ? 16 : 23}
      />
    </div>
  );
}

/** A shorter window, a smaller gauge beside the main one. */
function SecondaryGauge({
  gauge,
  timezone,
  compact,
}: {
  gauge: Gauge;
  timezone: string;
  compact: boolean;
}) {
  const percent = percentLeft(gauge);
  return (
    <div style={{ ...block, gap: compact ? 3 : 10 }}>
      <div style={{ fontSize: compact ? 18 : 24, fontWeight: 600 }}>
        {gaugeTitle(gauge)}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: compact ? 5 : 8 }}>
        <div
          style={{
            fontSize: compact ? 30 : 40,
            fontWeight: 600,
            lineHeight: 1,
          }}
        >
          {formatAmount(gauge.remaining)}
        </div>
        <div style={{ fontSize: compact ? 15 : 20, color: MUTED }}>
          of {formatAmount(gauge.capacity)}
        </div>
      </div>
      <div style={{ fontSize: compact ? 15 : 20, color: MUTED }}>
        {percent}% left
      </div>
      <Bar fraction={percent / 100} height={compact ? 12 : 16} />
      <ProjectionLine
        text={projectionLine(gauge, timezone)}
        warning={gauge.warning}
        fontSize={compact ? 14 : 18}
      />
    </div>
  );
}

/** A horizontal bar, filled to `fraction` (0…1) for what is left. */
function Bar({ fraction, height }: { fraction: number; height: number }) {
  const filled = Math.round(clamp(fraction, 0, 1) * 1000) / 10;
  return (
    <div style={{ ...track, height }}>
      <div
        style={{
          display: 'flex',
          width: `${filled}%`,
          height,
          backgroundColor: '#000000',
        }}
      />
    </div>
  );
}

/** The projection and reset, in the warning style when it lands first. */
function ProjectionLine({
  text,
  warning,
  fontSize,
}: {
  text: string;
  warning: boolean;
  fontSize: number;
}) {
  return (
    <div style={{ display: 'flex' }}>
      <div
        style={{
          display: 'flex',
          alignSelf: 'flex-start',
          padding: warning ? '4px 14px' : 0,
          backgroundColor: warning ? '#000000' : 'transparent',
          color: warning ? '#ffffff' : MUTED,
          fontSize,
          fontWeight: warning ? 600 : 400,
        }}
      >
        {text}
      </div>
    </div>
  );
}

/** This week's drain: the main gauge's remaining over its recent readings. */
export const gaugeSparklineWidget: Widget = (data, size, settings) => {
  const primary = primaryGauge(gaugesForInstance(data, settings));
  if (primary === null) {
    return <Placeholder />;
  }
  const points = readingsFor(primary.id, data);
  return (
    <div style={frame}>
      <div style={titleRow}>
        <div style={{ fontSize: 24, fontWeight: 600 }}>
          This week · {gaugeTitle(primary)}
        </div>
        <div style={{ fontSize: 19, color: MUTED }}>
          left, 0–{formatAmount(primary.capacity)}
        </div>
      </div>
      {points.length < 2 ? (
        <div style={collecting}>collecting readings…</div>
      ) : (
        <Sparkline points={points} capacity={primary.capacity} size={size} />
      )}
    </div>
  );
};

/** The line chart itself: remaining over time, oldest first. */
function Sparkline({
  points,
  capacity,
  size,
}: {
  points: readonly { at: Date; remaining: number }[];
  capacity: number;
  size: WidgetSize;
}) {
  const width = Math.max(1, size.width - SPARK_PAD_X * 2);
  const height = Math.max(1, size.height - SPARK_PAD_Y * 2 - SPARK_TITLE);
  const first = points[0]!.at.getTime();
  const last = points[points.length - 1]!.at.getTime();
  const span = Math.max(1, last - first);
  const scale = capacity > 0 ? capacity : 1;

  const coordinates = points.map((point) => {
    const x = ((point.at.getTime() - first) / span) * width;
    const y = height - clamp(point.remaining / scale, 0, 1) * height;
    return `${round(x)},${round(y)}`;
  });

  return (
    <div style={{ display: 'flex', padding: `${SPARK_PAD_Y}px ${SPARK_PAD_X}px` }}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        xmlns="http://www.w3.org/2000/svg"
      >
        <line
          x1={0}
          y1={height - 0.5}
          x2={width}
          y2={height - 0.5}
          stroke="#000000"
          strokeWidth={1}
        />
        <polyline
          points={coordinates.join(' ')}
          fill="none"
          stroke="#000000"
          strokeWidth={3}
        />
      </svg>
    </div>
  );
}

/** This week's readings of one gauge, oldest first, as chart points. */
function readingsFor(
  gaugeId: string,
  data: WidgetData,
): { at: Date; remaining: number }[] {
  const readings = (data as Record<string, unknown>).gaugeReadings;
  if (!Array.isArray(readings)) {
    return [];
  }
  return (readings as readonly Reading[])
    .filter((reading) => isReading(reading) && gaugeIdOf(reading) === gaugeId)
    .map((reading) => ({ at: reading.at, remaining: remainingOf(reading) }))
    .filter((point) => Number.isFinite(point.remaining))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** One reading's remaining: an allowance's limit less its use, a balance. */
function remainingOf(reading: Reading): number {
  return reading.kind === 'allowance' ? reading.limit - reading.used : reading.balance;
}

/** The minutes-precision weekday and time of an instant, in `timezone`. */
export function formatInstant(date: Date, timezone: string): string {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hourCycle: 'h23',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC',
      hourCycle: 'h23',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  const parts = format.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${read('weekday')} ${read('hour')}:${read('minute')}`;
}

/** `empty Thu 14:00 · reset Fri 09:00`, or `on track` when it will last. */
export function projectionLine(gauge: Gauge, timezone: string): string {
  const parts: string[] = [];
  if (gauge.remaining <= 0) {
    parts.push('empty now');
  } else if (gauge.projection === null) {
    parts.push('on track');
  } else {
    parts.push(`empty ${formatInstant(gauge.projection, timezone)}`);
  }
  if (gauge.resetsAt !== null) {
    parts.push(`reset ${formatInstant(gauge.resetsAt, timezone)}`);
  }
  return parts.join(' · ');
}

/** The share of the gauge still left, as a whole percent. */
export function percentLeft(gauge: Gauge): number {
  if (gauge.capacity <= 0) {
    return 0;
  }
  return Math.round(clamp(gauge.remaining / gauge.capacity, 0, 1) * 100);
}

/** How the widget names a gauge: `Anthropic · Weekly`, or just `Balance`. */
function gaugeTitle(gauge: Gauge): string {
  const provider = PROVIDER_NAMES[gauge.provider] ?? capitalize(gauge.provider);
  return gauge.window === 'balance'
    ? `${provider} Balance`
    : `${provider} · ${gauge.label}`;
}

/** A number with at most two decimals, without trailing zeros. */
function formatAmount(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

function timezoneFrom(data: WidgetData): string {
  const settings = (data as Record<string, unknown>).settings;
  if (typeof settings === 'object' && settings !== null) {
    const timezone = (settings as Record<string, unknown>).timezone;
    if (typeof timezone === 'string') {
      return timezone;
    }
  }
  return 'UTC';
}

/** Window ranks: the weekly allowance first, a short window last. */
function rankOf(gauge: Gauge): number {
  if (gauge.window === 'week') {
    return 0;
  }
  return gauge.window === 'balance' ? 1 : 2;
}

function capitalize(value: string): string {
  return value.length === 0 ? value : value[0]!.toUpperCase() + value.slice(1);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function isGauge(value: unknown): value is Gauge {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const gauge = value as Partial<Gauge>;
  return (
    typeof gauge.id === 'string' &&
    typeof gauge.provider === 'string' &&
    typeof gauge.window === 'string' &&
    typeof gauge.label === 'string' &&
    typeof gauge.capacity === 'number' &&
    typeof gauge.remaining === 'number' &&
    typeof gauge.warning === 'boolean' &&
    typeof gauge.burnRate === 'number'
  );
}

function isReading(value: unknown): value is Reading {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const reading = value as Partial<Reading>;
  return (
    typeof reading.provider === 'string' &&
    typeof reading.window === 'string' &&
    (reading.kind === 'allowance' || reading.kind === 'balance')
  );
}

function Placeholder() {
  return (
    <div style={{ ...frame, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
      <div style={{ fontSize: 40, fontWeight: 600 }}>AI usage</div>
      <div style={{ fontSize: 24, color: MUTED }}>no readings yet</div>
    </div>
  );
}

/** The widget's own padding; the chart's is matched by the SPARK_ constants. */
const PAD = 24;
const SPARK_PAD_X = 28;
const SPARK_PAD_Y = 20;
const SPARK_TITLE = 40;

/** Below this height the gauge uses its compact (one-grid-row) scale. */
const COMPACT_BELOW = 220;

const frame = {
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  boxSizing: 'border-box',
  padding: `${PAD}px`,
  color: '#000000',
} as const;

const compactFrame = {
  ...frame,
  padding: '12px 24px',
} as const;

const column = {
  display: 'flex',
  flexDirection: 'column',
  flexBasis: 0,
} as const;

const primaryColumn = { ...column, flexGrow: 2 } as const;
const secondaryColumn = { ...column, flexGrow: 1 } as const;

const block = {
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
} as const;

const titleRow = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
} as const;

const track = {
  display: 'flex',
  width: '100%',
  backgroundColor: TRACK,
} as const;

const collecting = {
  display: 'flex',
  flexGrow: 1,
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 24,
  color: MUTED,
} as const;
