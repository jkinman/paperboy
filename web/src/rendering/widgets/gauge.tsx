import { gaugeIdOf } from '../../gauges';
import type { Gauge, Reading } from '../../gauges';
import { clamp } from '../../lib/clamp';
import { readGaugeSettings } from '../widget-settings';
import type { Widget, WidgetData, WidgetSize } from '../types';
import {
  DARK,
  DISPLAY,
  ellipsis,
  EmptyPanel,
  gutter,
  INK,
  LIGHT,
  Panel,
  Pill,
  SectionLabel,
  SegmentBar,
} from './kit';

const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  openrouter: 'OpenRouter',
  anthropic: 'Claude',
  grok: 'Grok',
};

const BODY_PAD_Y = 10;

export function gaugesFrom(data: WidgetData): Gauge[] {
  const gauges = (data as Record<string, unknown>).gauges;
  if (!Array.isArray(gauges)) {
    return [];
  }
  return gauges
    .filter(isGauge)
    .sort((a, b) => rankOf(a) - rankOf(b) || a.id.localeCompare(b.id));
}
export function primaryGauge(gauges: readonly Gauge[]): Gauge | null {
  return gauges.length === 0 ? null : gauges[0]!;
}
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
export const gaugeWidget: Widget = (data, size, settings) => {
  const gauges = gaugesForInstance(data, settings);
  const primary = primaryGauge(gauges);
  if (primary === null) {
    return <EmptyPanel label="AI usage" message="No readings yet" size={size} />;
  }
  const timezone = timezoneFrom(data);
  const secondary = secondaryGauge(gauges);
  const short = size.height <= 160;
  const narrow = size.width <= 200;
  const showSecondary = secondary !== null && !(short && narrow);
  const trend = readingsFor(primary.id, data);
  const trendHeight = trend.length >= 2 ? trendSpace(size, showSecondary) : 0;

  return (
    <Panel
      label={providerName(primary)}
      meta={bandMeta(primary, timezone, size)}
      size={size}
      padding={`${BODY_PAD_Y}px ${gutter(size)}px`}
    >
      <Headline gauge={primary} timezone={timezone} size={size} />
      <div style={{ display: 'flex', marginTop: short ? 8 : 14 }}>
        <SegmentBar
          fraction={percentLeft(primary) / 100}
          segments={narrow ? 10 : 20}
          height={short ? 14 : size.height >= 480 ? 30 : 22}
        />
      </div>
      {narrow || !short ? (
        <div style={{ display: 'flex', marginTop: 8 }}>
          <Status gauge={primary} timezone={timezone} fontSize={narrow ? 13 : 16} />
        </div>
      ) : null}
      {trendHeight >= 60 ? (
        <div style={{ display: 'flex', marginTop: 14 }}>
          <Sparkline
            points={trend}
            capacity={primary.capacity}
            width={size.width - gutter(size) * 2}
            height={trendHeight}
            timezone={timezone}
          />
        </div>
      ) : null}
      {showSecondary && secondary !== null ? (
        <SecondaryRow gauge={secondary} timezone={timezone} size={size} />
      ) : null}
    </Panel>
  );
};

function trendSpace(size: WidgetSize, hasSecondary: boolean): number {
  if (size.height <= 160) {
    return 0;
  }
  const inner = size.height - 30 - BODY_PAD_Y * 2;
  const headline = headlineSize(size) + (size.width <= 200 ? 22 : 0);
  const bar = 14 + (size.height >= 480 ? 30 : 22);
  const status = 30;
  const secondary = hasSecondary ? (size.width <= 200 ? 96 : 80) : 0;
  return inner - headline - bar - status - secondary - 28;
}

function Headline({ gauge, timezone, size }: { gauge: Gauge; timezone: string; size: WidgetSize }) {
  const short = size.height <= 160;
  const narrow = size.width <= 200;
  const fontSize = headlineSize(size);
  return (
    <div style={{ display: 'flex', alignItems: narrow ? 'flex-start' : 'center', flexDirection: narrow ? 'column' : 'row', gap: narrow ? 2 : 14 }}>
      <span
        style={{
          fontFamily: DISPLAY,
          fontWeight: 900,
          fontSize,
          lineHeight: 1,
          letterSpacing: -fontSize * 0.04,
        }}
      >
        {headlineValue(gauge)}
      </span>
      {narrow && short ? null : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
          <span style={{ ...ellipsis, fontSize: narrow ? 14 : short ? 16 : 20, fontWeight: 600 }}>
            {caption(gauge)}
          </span>
          {short && !narrow ? <Status gauge={gauge} timezone={timezone} fontSize={14} /> : null}
        </div>
      )}
    </div>
  );
}

function headlineSize(size: WidgetSize): number {
  if (size.width <= 200) {
    return size.height <= 160 ? 44 : 64;
  }
  if (size.height <= 160) {
    return 56;
  }
  return size.height >= 480 && size.width >= 600 ? 124 : 92;
}

function Status({ gauge, timezone, fontSize }: { gauge: Gauge; timezone: string; fontSize: number }) {
  if (gauge.remaining <= 0) {
    return <Pill>Empty now</Pill>;
  }
  if (gauge.warning && gauge.projection !== null) {
    return <Pill>Empty {formatInstant(gauge.projection, timezone)}</Pill>;
  }
  return (
    <span style={{ ...ellipsis, fontSize, color: DARK }}>{statusText(gauge, timezone)}</span>
  );
}

function SecondaryRow({ gauge, timezone, size }: { gauge: Gauge; timezone: string; size: WidgetSize }) {
  const short = size.height <= 160;
  const narrow = size.width <= 200;
  const until = gauge.resetsAt === null ? null : `until ${formatInstant(gauge.resetsAt, timezone)}`;
  if (short) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 'auto' }}>
        <span style={{ display: 'flex', width: 62, flexShrink: 0 }}>
          <SectionLabel>{gauge.label}</SectionLabel>
        </span>
        <SegmentBar fraction={percentLeft(gauge) / 100} segments={10} height={10} />
        <span style={{ fontSize: 15, fontWeight: 800, flexShrink: 0 }}>{headlineValue(gauge)}</span>
        {until === null || size.width < 400 ? null : (
          <span style={{ fontSize: 13, color: DARK, flexShrink: 0 }}>{until}</span>
        )}
      </div>
    );
  }
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        marginTop: 'auto',
        paddingTop: 8,
        borderTop: `3px solid ${INK}`,
        gap: 6,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <SectionLabel>{providerName(gauge)} · {gauge.label}</SectionLabel>
        {narrow || until === null ? null : (
          <span style={{ fontSize: 13, color: DARK }}>{until}</span>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span
          style={{
            fontFamily: DISPLAY,
            fontWeight: 900,
            fontSize: narrow ? 28 : 34,
            lineHeight: 1,
            flexShrink: 0,
          }}
        >
          {headlineValue(gauge)}
        </span>
        <SegmentBar fraction={percentLeft(gauge) / 100} segments={narrow ? 8 : 16} height={12} />
      </div>
      {narrow && until !== null ? (
        <span style={{ fontSize: 12, color: DARK }}>{until}</span>
      ) : null}
    </div>
  );
}

export const gaugeSparklineWidget: Widget = (data, size, settings) => {
  const primary = primaryGauge(gaugesForInstance(data, settings));
  if (primary === null) {
    return <EmptyPanel label="This week" message="No readings yet" size={size} />;
  }
  const timezone = timezoneFrom(data);
  const points = readingsFor(primary.id, data);
  const innerWidth = size.width - gutter(size) * 2;
  const innerHeight = size.height - 30 - BODY_PAD_Y * 2;
  return (
    <Panel
      label={`${providerName(primary)} · ${primary.label}`}
      meta={size.width <= 200 ? null : `${headlineValue(primary)} left`}
      size={size}
      padding={`${BODY_PAD_Y}px ${gutter(size)}px`}
    >
      {points.length < 2 ? (
        <div
          style={{
            display: 'flex',
            flexGrow: 1,
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 17,
            fontWeight: 600,
            color: DARK,
          }}
        >
          Collecting readings…
        </div>
      ) : (
        <Sparkline
          points={points}
          capacity={primary.capacity}
          width={innerWidth}
          height={innerHeight}
          timezone={timezone}
        />
      )}
    </Panel>
  );
};

function Sparkline({
  points,
  capacity,
  width,
  height,
  timezone,
}: {
  points: readonly { at: Date; remaining: number }[];
  capacity: number;
  width: number;
  height: number;
  timezone: string;
}) {
  const labelHeight = 16;
  const plotHeight = Math.max(10, height - labelHeight);
  const first = points[0]!.at.getTime();
  const last = points[points.length - 1]!.at.getTime();
  const span = Math.max(1, last - first);
  const scale = capacity > 0 ? capacity : 1;
  const coordinates = points.map((point) => ({
    x: round(((point.at.getTime() - first) / span) * (width - 2) + 1),
    y: round(plotHeight - 2 - clamp(point.remaining / scale, 0, 1) * (plotHeight - 6)),
  }));
  const line = coordinates.map((point) => `${point.x},${point.y}`).join(' ');
  const area = `M${coordinates[0]!.x},${plotHeight} ${coordinates
    .map((point) => `L${point.x},${point.y}`)
    .join(' ')} L${coordinates[coordinates.length - 1]!.x},${plotHeight} Z`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width, height }}>
      <svg width={width} height={plotHeight} viewBox={`0 0 ${width} ${plotHeight}`} xmlns="http://www.w3.org/2000/svg">
        <line x1={0} y1={4} x2={width} y2={4} stroke={LIGHT} strokeWidth={1} strokeDasharray="3 5" />
        <path d={area} fill={LIGHT} stroke="none" />
        <polyline points={line} fill="none" stroke={INK} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
        <line x1={0} y1={plotHeight - 1} x2={width} y2={plotHeight - 1} stroke={INK} strokeWidth={2} />
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', height: labelHeight, fontSize: 12, fontWeight: 600, color: DARK }}>
        <span>{formatInstant(points[0]!.at, timezone)}</span>
        <span>{formatInstant(points[points.length - 1]!.at, timezone)}</span>
      </div>
    </div>
  );
}

function readingsFor(gaugeId: string, data: WidgetData): { at: Date; remaining: number }[] {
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

function remainingOf(reading: Reading): number {
  return reading.kind === 'allowance' ? reading.limit - reading.used : reading.balance;
}

function providerName(gauge: Gauge): string {
  return PROVIDER_NAMES[gauge.provider] ?? capitalize(gauge.provider);
}

function bandMeta(gauge: Gauge, timezone: string, size: WidgetSize): string {
  if (size.width <= 200) {
    return gauge.label;
  }
  return gauge.resetsAt === null
    ? gauge.label
    : `${gauge.label} · resets ${formatInstant(gauge.resetsAt, timezone)}`;
}

function headlineValue(gauge: Gauge): string {
  return gauge.window === 'balance' ? `$${formatAmount(gauge.remaining)}` : `${percentLeft(gauge)}%`;
}

function caption(gauge: Gauge): string {
  if (gauge.window === 'balance') {
    return `of $${formatAmount(gauge.capacity)}`;
  }
  if (gauge.window === 'week') {
    return 'of the week left';
  }
  return `of ${gauge.label.toLowerCase()} left`;
}

function statusText(gauge: Gauge, timezone: string): string {
  if (gauge.projection === null) {
    return 'on track';
  }
  if (gauge.resetsAt !== null && gauge.projection.getTime() >= gauge.resetsAt.getTime()) {
    return 'lasts until the reset';
  }
  return `runs out ${formatInstant(gauge.projection, timezone)}`;
}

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
export function percentLeft(gauge: Gauge): number {
  if (gauge.capacity <= 0) {
    return 0;
  }
  return Math.round(clamp(gauge.remaining / gauge.capacity, 0, 1) * 100);
}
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

