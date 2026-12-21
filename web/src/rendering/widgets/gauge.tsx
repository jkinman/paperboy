import type { Gauge } from '../../gauges';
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
  Panel,
  Pill,
  SectionLabel,
  SegmentBar,
  chevronHeight,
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
export function weekLeftFrom(data: WidgetData, id: string): number | null {
  const weekLeft = data.weekLeft;
  if (typeof weekLeft !== 'object' || weekLeft === null) {
    return null;
  }
  const left = (weekLeft as Record<string, unknown>)[id];
  return typeof left === 'number' ? left : null;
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
  const weekLeft = weekLeftFrom(data, primary.id);
  const barHeight = short ? 14 : size.height >= 480 ? 30 : 22;
  const barGap = Math.max(short ? 8 : 14, weekLeft === null ? 0 : chevronHeight(barHeight) + 3);
  const showSecondary = secondary !== null && !(short && narrow);

  return (
    <Panel
      label={providerName(primary)}
      meta={primary.label}
      size={size}
      padding={`${BODY_PAD_Y}px ${gutter(size)}px`}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flexGrow: short ? 0 : 1,
          justifyContent: 'center',
          paddingBottom: short ? 0 : 10,
        }}
      >
        <Headline gauge={primary} timezone={timezone} size={size} />
        <div style={{ display: 'flex', marginTop: barGap }}>
          <SegmentBar
            fraction={percentLeft(primary) / 100}
            segments={narrow ? 10 : 20}
            height={barHeight}
            weekLeft={weekLeft}
          />
        </div>
        {narrow || !short ? (
          <div style={{ display: 'flex', marginTop: 8 }}>
            <Status gauge={primary} timezone={timezone} fontSize={narrow ? 13 : 16} />
          </div>
        ) : null}
      </div>
      {showSecondary && secondary !== null ? (
        <SecondaryRow gauge={secondary} timezone={timezone} size={size} />
      ) : null}
    </Panel>
  );
};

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
  return (
    <span style={{ ...ellipsis, fontSize, color: DARK }}>{resetLine(gauge, timezone)}</span>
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

function providerName(gauge: Gauge): string {
  return PROVIDER_NAMES[gauge.provider] ?? capitalize(gauge.provider);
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
export function resetLine(gauge: Gauge, timezone: string): string {
  return gauge.resetsAt === null
    ? ''
    : `resets ${formatInstant(gauge.resetsAt, timezone)}`;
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
    typeof gauge.remaining === 'number'
  );
}
