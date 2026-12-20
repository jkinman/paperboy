import type { Gauge } from '../../gauges';
import { clamp } from '../../lib/clamp';
import { readGaugeSettings } from '../widget-settings';
import type { Widget, WidgetData } from '../types';

const MUTED = '#4a4a4a';

const TRACK = '#d0d0d0';

const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  openrouter: 'OpenRouter',
  anthropic: 'Anthropic',
  grok: 'Grok',
};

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
    return <Placeholder />;
  }
  const timezone = timezoneFrom(data);
  const secondary = secondaryGauge(gauges);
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
        alignItems: 'center',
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
      <div style={{ fontSize: compact ? 16 : 23, color: MUTED }}>
        {resetLine(gauge, timezone)}
      </div>
    </div>
  );
}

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
      <div style={{ fontSize: compact ? 14 : 18, color: MUTED }}>
        {resetLine(gauge, timezone)}
      </div>
    </div>
  );
}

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

function gaugeTitle(gauge: Gauge): string {
  const provider = PROVIDER_NAMES[gauge.provider] ?? capitalize(gauge.provider);
  return gauge.window === 'balance'
    ? `${provider} Balance`
    : `${provider} · ${gauge.label}`;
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

function Placeholder() {
  return (
    <div style={{ ...frame, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
      <div style={{ fontSize: 40, fontWeight: 600 }}>AI usage</div>
      <div style={{ fontSize: 24, color: MUTED }}>no readings yet</div>
    </div>
  );
}

const PAD = 24;

const COMPACT_BELOW = 220;

const frame = {
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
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
