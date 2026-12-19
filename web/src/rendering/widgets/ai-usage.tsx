import type { Gauge } from '../../gauges';
import { clamp } from '../../lib/clamp';
import {
  isOpenRouterSpend,
  OPENROUTER_SPEND_SOURCE_ID,
  type OpenRouterSpend,
} from '../../sources/openrouter-spend';
import { GROK_SOURCE_ID, isGrokUsage, type GrokUsage } from '../../sources/grok';
import {
  GROKBOT_SOURCE_ID,
  isGrokBotUsage,
  shortBotName,
  type GrokBotUsage,
} from '../../sources/grokbot';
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
  const grokBot = sourceValue(data, GROKBOT_SOURCE_ID, isGrokBotUsage);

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
      <Section title="Grok · left" aside={grokBot === null ? null : `as of ${shortDate(grokBot.snapshotDate)}`}>
        <GrokBotRows grokBot={grokBot} grok={grok} timezone={timezone} />
      </Section>
    </div>
  );
};

function Section({
  title,
  aside = null,
  children,
}: {
  title: string;
  aside?: string | null;
  children: unknown;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ ...row, justifyContent: 'space-between', color: MUTED }}>
        <div style={{ fontSize: 22, fontWeight: 600 }}>{title}</div>
        {aside === null ? null : <div style={{ fontSize: 18 }}>{aside}</div>}
      </div>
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
  return (
    <PercentRow
      name={name}
      percent={percentLeft(gauge)}
      reset={gauge.resetsAt === null ? '' : `resets ${formatInstant(gauge.resetsAt, timezone)}`}
      empty={
        gauge.warning && gauge.projection !== null
          ? `empty ${formatInstant(gauge.projection, timezone)}`
          : null
      }
    />
  );
}

function PercentRow({
  name,
  percent,
  reset,
  empty,
}: {
  name: string;
  percent: number;
  reset: string;
  empty: string | null;
}) {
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

function GrokBotRows({
  grokBot,
  grok,
  timezone,
}: {
  grokBot: GrokBotUsage | null;
  grok: GrokUsage | null;
  timezone: string;
}) {
  const left = grokBot === null ? null : Math.round(clamp(100 - grokBot.weeklyPctUsed, 0, 100));
  const reset =
    grokBot?.resetsAt != null
      ? `resets ${formatInstant(new Date(grokBot.resetsAt), timezone)}`
      : (grokBot?.resetLabel ?? '');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {left === null ? (
        <div style={{ ...row, fontSize: 22, color: MUTED }}>
          weekly limit not connected: add GROKBOT_SUPABASE_URL and GROKBOT_SUPABASE_KEY
        </div>
      ) : (
        <PercentRow name="Weekly" percent={left} reset={reset} empty={null} />
      )}
      {grokBot === null ? null : <div style={{ ...row, fontSize: 19 }}>{botLine(grokBot)}</div>}
      <div style={{ ...row, fontSize: 19, color: MUTED }}>{creditLine(grokBot, grok)}</div>
    </div>
  );
}

export function botLine(grokBot: GrokBotUsage): string {
  const parts: string[] = [];
  if (grokBot.grokBotPctOfLimit !== null) {
    parts.push(`Bots used ${formatPct(grokBot.grokBotPctOfLimit)} of limit`);
  }
  for (const bot of grokBot.bots.slice(0, 3)) {
    parts.push(`${shortBotName(bot.name)} ${formatPct(bot.sharePct)}`);
  }
  return parts.join(' · ');
}

export function creditLine(grokBot: GrokBotUsage | null, grok: GrokUsage | null): string {
  const parts: string[] = [];
  const credits = grok?.balance ?? grokBot?.creditsUsd ?? null;
  if (credits !== null) {
    parts.push(`xAI credits ${formatUsd(credits)}`);
  }
  if (grok !== null) {
    parts.push(`spent today ${formatUsd(grok.today ?? undefined)}`);
    parts.push(`week ${formatUsd(grok.week ?? undefined)}`);
    const note = trackingNote(grok.trackedSince ?? null);
    if (note !== null) {
      parts.push(note.replace('counting ', ''));
    }
  }
  return parts.length === 0 ? 'credits not connected: add XAI_MANAGEMENT_KEY' : parts.join(' · ');
}

function formatPct(value: number): string {
  return `${Math.round(value * 10) / 10}%`;
}

function shortDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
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
