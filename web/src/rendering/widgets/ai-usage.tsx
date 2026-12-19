import type { Gauge } from '../../gauges';
import { clamp } from '../../lib/clamp';
import {
  isOpenRouterSpend,
  OPENROUTER_SPEND_SOURCE_ID,
  type OpenRouterSpend,
} from '../../sources/openrouter-spend';
import { GROK_SOURCE_ID, isGrokUsage, type GrokUsage } from '../../sources/grok';
import type { Widget, WidgetData } from '../types';
import { formatInstant, gaugesFrom, percentLeft } from './gauge';

const MUTED = '#4a4a4a';

const TRACK = '#d0d0d0';

export const aiUsageWidget: Widget = (data) => {
  const gauges = gaugesFrom(data);
  const timezone = timezoneFrom(data);
  const weekly = gauges.find((gauge) => gauge.id === 'anthropic.week') ?? null;
  const fiveHour = gauges.find((gauge) => gauge.id === 'anthropic.5h') ?? null;
  const openRouterBalance =
    gauges.find((gauge) => gauge.id === 'openrouter.balance') ?? null;
  const spend = sourceValue(data, OPENROUTER_SPEND_SOURCE_ID, isOpenRouterSpend);
  const grok = sourceValue(data, GROK_SOURCE_ID, isGrokUsage);

  return (
    <div style={frame}>
      <Section title="Anthropic · left">
        <AllowanceRow name="Weekly" gauge={weekly} timezone={timezone} />
        <AllowanceRow name="5-hour" gauge={fiveHour} timezone={timezone} />
      </Section>
      <Divider />
      <Section title="OpenRouter">
        <MoneyRow
          cells={[
            ['Today', spend?.today],
            ['This week', spend?.week],
            ['This month', spend?.month],
            ['Balance', openRouterBalance?.remaining],
          ]}
          missing={spend === null ? 'spend: waiting for first fetch' : null}
        />
      </Section>
      <Divider />
      <Section title="Grok">
        <GrokRow grok={grok} />
      </Section>
    </div>
  );
};

function Section({ title, children }: { title: string; children: unknown }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 22, fontWeight: 600, color: MUTED }}>{title}</div>
      {children as never}
    </div>
  );
}

function Divider() {
  return <div style={{ display: 'flex', height: 2, backgroundColor: '#000000' }} />;
}

function AllowanceRow({
  name,
  gauge,
  timezone,
}: {
  name: string;
  gauge: Gauge | null;
  timezone: string;
}) {
  if (gauge === null) {
    return (
      <div style={{ ...row, fontSize: 24, color: MUTED }}>
        <div style={{ width: 120, fontWeight: 600, color: '#000000' }}>{name}</div>
        no reading yet
      </div>
    );
  }
  const percent = percentLeft(gauge);
  const reset =
    gauge.resetsAt === null ? '' : `resets ${formatInstant(gauge.resetsAt, timezone)}`;
  const empty =
    gauge.warning && gauge.projection !== null
      ? `empty ${formatInstant(gauge.projection, timezone)}`
      : null;
  return (
    <div style={{ ...row, gap: 16 }}>
      <div style={{ width: 120, fontSize: 26, fontWeight: 600 }}>{name}</div>
      <div style={{ width: 110, fontSize: 34, fontWeight: 600, textAlign: 'right' }}>
        {`${percent}%`}
      </div>
      <Bar fraction={percent / 100} />
      <div style={{ display: 'flex', flexDirection: 'column', width: 190 }}>
        <div style={{ fontSize: 20 }}>{reset}</div>
        {empty === null ? null : (
          <div
            style={{
              display: 'flex',
              alignSelf: 'flex-start',
              padding: '1px 8px',
              backgroundColor: '#000000',
              color: '#ffffff',
              fontSize: 18,
              fontWeight: 600,
            }}
          >
            {empty}
          </div>
        )}
      </div>
    </div>
  );
}

function Bar({ fraction }: { fraction: number }) {
  const filled = Math.round(clamp(fraction, 0, 1) * 1000) / 10;
  return (
    <div style={{ display: 'flex', flexGrow: 1, height: 22, backgroundColor: TRACK }}>
      <div style={{ display: 'flex', width: `${filled}%`, backgroundColor: '#000000' }} />
    </div>
  );
}

function MoneyRow({
  cells,
  missing,
}: {
  cells: readonly (readonly [string, number | undefined])[];
  missing: string | null;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        {cells.map(([label, amount]) => (
          <div key={label} style={{ display: 'flex', flexDirection: 'column', width: 175 }}>
            <div style={{ fontSize: 19, color: MUTED }}>{label}</div>
            <div style={{ fontSize: 36, fontWeight: 600, lineHeight: 1.1 }}>
              {formatUsd(amount)}
            </div>
          </div>
        ))}
      </div>
      {missing === null ? null : (
        <div style={{ fontSize: 17, color: MUTED }}>{missing}</div>
      )}
    </div>
  );
}

function GrokRow({ grok }: { grok: GrokUsage | null }) {
  if (grok === null) {
    return (
      <div style={{ ...row, fontSize: 22, color: MUTED }}>
        not connected: add XAI_MANAGEMENT_KEY in Doppler
      </div>
    );
  }
  return (
    <MoneyRow
      cells={[
        ['Today', grok.today ?? undefined],
        ['This week', grok.week ?? undefined],
        ['This month', grok.month ?? undefined],
        ['Balance', grok.balance ?? undefined],
      ]}
      missing={trackingNote(grok.trackedSince ?? null)}
    />
  );
}

export function trackingNote(trackedSince: string | null): string | null {
  if (trackedSince === null) {
    return null;
  }
  const date = new Date(`${trackedSince}T00:00:00Z`);
  const label = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `counting since ${label}`;
}

export function formatUsd(amount: number | undefined): string {
  if (amount === undefined || !Number.isFinite(amount)) {
    return '—';
  }
  if (Math.abs(amount) >= 1000) {
    return `$${Math.round(amount).toLocaleString('en-US')}`;
  }
  return `$${amount.toFixed(2)}`;
}

function sourceValue<T>(
  data: WidgetData,
  id: string,
  guard: (value: unknown) => value is T,
): T | null {
  const sources = data.sources;
  if (typeof sources !== 'object' || sources === null) {
    return null;
  }
  const value = (sources as Record<string, unknown>)[id];
  return guard(value) ? value : null;
}

function timezoneFrom(data: WidgetData): string {
  const settings = data.settings;
  if (typeof settings === 'object' && settings !== null) {
    const timezone = (settings as Record<string, unknown>).timezone;
    if (typeof timezone === 'string') {
      return timezone;
    }
  }
  return 'UTC';
}

const frame = {
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  boxSizing: 'border-box',
  padding: '18px 24px',
  justifyContent: 'space-between',
  color: '#000000',
} as const;

const row = {
  display: 'flex',
  alignItems: 'center',
} as const;
