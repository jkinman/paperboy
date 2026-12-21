import type { ReactNode } from 'react';

import type { Gauge } from '../../gauges';
import { clamp } from '../../lib/clamp';
import {
  isOpenRouterSpend,
  OPENROUTER_SPEND_SOURCE_ID,
} from '../../sources/openrouter-spend';
import { GROK_SOURCE_ID, isGrokUsage, type GrokUsage } from '../../sources/grok';
import {
  GROKBOT_SOURCE_ID,
  isGrokBotUsage,
  shortBotName,
  type GrokBotUsage,
} from '../../sources/grokbot';
import type { Widget, WidgetData, WidgetSize } from '../types';
import { formatInstant, gaugesFrom, percentLeft, weekLeftFrom } from './gauge';
import {
  DARK,
  DISPLAY,
  ellipsis,
  gutter,
  INK,
  Panel,
  Pill,
  SectionLabel,
  SegmentBar,
} from './kit';

const BODY_PAD_Y = 8;
const GROUP_HEADER = 26;
const PERCENT_ROW = 32;
const MONEY_ROW = 50;
const TEXT_ROW = 20;

interface Group {
  readonly key: string;
  readonly label: string;
  readonly height: number;
  readonly body: ReactNode;
}

export const aiUsageWidget: Widget = (data, size) => {
  const gauges = gaugesFrom(data);
  const timezone = timezoneFrom(data);
  const weekly = gauges.find((gauge) => gauge.id === 'anthropic.week') ?? null;
  const fiveHour = gauges.find((gauge) => gauge.id === 'anthropic.5h') ?? null;
  const balance = gauges.find((gauge) => gauge.id === 'openrouter.balance') ?? null;
  const spend = sourceValue(data, OPENROUTER_SPEND_SOURCE_ID, isOpenRouterSpend);
  const grok = sourceValue(data, GROK_SOURCE_ID, isGrokUsage);
  const grokBot = sourceValue(data, GROKBOT_SOURCE_ID, isGrokBotUsage);
  const narrow = size.width <= 200;
  const roomy = size.height >= 480;

  const cells: (readonly [string, number | undefined])[] = narrow
    ? [
        ['Week', spend?.week],
        ['Balance', balance?.remaining],
      ]
    : size.width <= 400
      ? [
          ['Today', spend?.today],
          ['Week', spend?.week],
          ['Month', spend?.month],
        ]
      : [
          ['Today', spend?.today],
          ['This week', spend?.week],
          ['This month', spend?.month],
          ['Balance', balance?.remaining],
        ];

  const grokLeft =
    grokBot === null ? null : Math.round(clamp(100 - grokBot.weeklyPctUsed, 0, 100));
  const grokReset =
    grokBot?.resetsAt != null
      ? `resets ${formatInstant(new Date(grokBot.resetsAt), timezone)}`
      : (grokBot?.resetLabel ?? null);

  const groups: Group[] = [
    {
      key: 'claude',
      label: 'Claude · left',
      height: GROUP_HEADER + rowHeight(roomy) * 2,
      body: (
        <>
          <AllowanceRow name="Weekly" gauge={weekly} weekLeft={weekLeftFrom(data, 'anthropic.week')} timezone={timezone} size={size} roomy={roomy} />
          <AllowanceRow name="5-hour" gauge={fiveHour} weekLeft={null} timezone={timezone} size={size} roomy={roomy} />
        </>
      ),
    },
    {
      key: 'openrouter',
      label: 'OpenRouter',
      height: GROUP_HEADER + (roomy ? 70 : MONEY_ROW),
      body: spend === null && balance === null ? (
        <Note text="Waiting for the first fetch" />
      ) : (
        <MoneyRow cells={cells} narrow={narrow} roomy={roomy} cellWidth={(size.width - gutter(size) * 2) / cells.length} />
      ),
    },
    {
      key: 'grok',
      label: 'Grok · left',
      height: GROUP_HEADER + (grokLeft === null ? TEXT_ROW : rowHeight(roomy)) + TEXT_ROW,
      body: (
        <>
          {grokLeft === null ? (
            <Note text="Weekly limit not connected" />
          ) : (
            <PercentRow name="Weekly" percent={grokLeft} detail={grokReset} weekLeft={weekLeftFrom(data, GROKBOT_SOURCE_ID)} warning={null} size={size} roomy={roomy} />
          )}
          <Note text={creditLine(grokBot, grok)} />
        </>
      ),
    },
  ];

  const available = size.height - 30 - BODY_PAD_Y * 2;
  const shown: Group[] = [];
  let used = 0;
  for (const group of groups) {
    if (used + group.height > available && shown.length > 0) {
      break;
    }
    shown.push(group);
    used += group.height;
  }

  return (
    <Panel label="AI usage" size={size} padding={`${BODY_PAD_Y}px ${gutter(size)}px`}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flexGrow: 1,
          justifyContent: shown.length > 1 ? 'space-between' : 'flex-start',
        }}
      >
        {shown.map((group, index) => (
          <div key={group.key} style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                height: GROUP_HEADER,
                borderTop: index === 0 ? 'none' : `3px solid ${INK}`,
                paddingTop: index === 0 ? 0 : 4,
              }}
            >
              <SectionLabel>{group.label}</SectionLabel>
            </div>
            {group.body}
          </div>
        ))}
      </div>
    </Panel>
  );
};

function rowHeight(roomy: boolean): number {
  return roomy ? 46 : PERCENT_ROW;
}

function AllowanceRow({
  name,
  gauge,
  weekLeft,
  timezone,
  size,
  roomy,
}: {
  name: string;
  gauge: Gauge | null;
  weekLeft: number | null;
  timezone: string;
  size: WidgetSize;
  roomy: boolean;
}) {
  if (gauge === null) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', height: rowHeight(roomy), gap: 10 }}>
        <span style={{ width: size.width <= 200 ? 58 : 78, fontSize: 15, fontWeight: 800 }}>{name}</span>
        <span style={{ fontSize: 15, color: DARK }}>no reading yet</span>
      </div>
    );
  }
  return (
    <PercentRow
      name={name}
      percent={percentLeft(gauge)}
      detail={gauge.resetsAt === null ? null : `resets ${formatInstant(gauge.resetsAt, timezone)}`}
      warning={
        gauge.remaining <= 0
          ? 'Empty'
          : null
      }
      weekLeft={weekLeft}
      size={size}
      roomy={roomy}
    />
  );
}

function PercentRow({
  name,
  percent,
  detail,
  warning,
  weekLeft,
  size,
  roomy,
}: {
  name: string;
  percent: number;
  detail: string | null;
  warning: string | null;
  weekLeft: number | null;
  size: WidgetSize;
  roomy: boolean;
}) {
  const narrow = size.width <= 200;
  const showDetail = size.width >= 600;
  return (
    <div style={{ display: 'flex', alignItems: 'center', height: rowHeight(roomy), gap: narrow ? 8 : 12 }}>
      <span style={{ width: narrow ? 58 : roomy ? 88 : 78, flexShrink: 0, fontSize: narrow ? 14 : roomy ? 18 : 16, fontWeight: 800 }}>
        {name}
      </span>
      <SegmentBar fraction={percent / 100} segments={narrow ? 8 : 16} height={narrow ? 12 : roomy ? 24 : 16} weekLeft={weekLeft} />
      <span
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          width: narrow ? 42 : roomy ? 76 : 58,
          flexShrink: 0,
          fontFamily: DISPLAY,
          fontWeight: 900,
          fontSize: narrow ? 18 : roomy ? 32 : 24,
        }}
      >
        {percent}%
      </span>
      {showDetail ? (
        <span style={{ display: 'flex', width: 150, flexShrink: 0 }}>
          {warning === null ? (
            <span style={{ ...ellipsis, fontSize: 14, color: DARK }}>{detail ?? ''}</span>
          ) : (
            <Pill small>{warning}</Pill>
          )}
        </span>
      ) : null}
    </div>
  );
}

function MoneyRow({
  cells,
  narrow,
  roomy,
  cellWidth,
}: {
  cells: readonly (readonly [string, number | undefined])[];
  narrow: boolean;
  roomy: boolean;
  cellWidth: number;
}) {
  const big = Math.min(40, Math.floor(cellWidth / 4.4));
  return (
    <div style={{ display: 'flex', height: roomy ? 70 : MONEY_ROW, alignItems: 'center' }}>
      {cells.map(([label, amount]) => (
        <div key={label} style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, flexBasis: 0 }}>
          <span style={{ fontSize: roomy ? 14 : 12, fontWeight: 600, color: DARK }}>{label}</span>
          <span
            style={{
              fontFamily: DISPLAY,
              fontWeight: 900,
              fontSize: narrow ? 22 : roomy ? big : Math.min(28, big),
              lineHeight: 1.1,
            }}
          >
            {formatUsd(amount)}
          </span>
        </div>
      ))}
    </div>
  );
}

function Note({ text }: { text: string }) {
  return (
    <span style={{ ...ellipsis, display: 'block', height: TEXT_ROW, fontSize: 14, color: DARK }}>
      {text}
    </span>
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

