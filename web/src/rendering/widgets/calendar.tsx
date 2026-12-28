import { CALENDAR_SOURCE_ID } from '../../calendar/constants';
import { shortDateLabel } from '../../calendar/agenda';
import type { AgendaDay, AgendaEvent, CalendarAgenda } from '../../calendar';
import type { Widget, WidgetData } from '../types';
import {
  bodyHeight,
  DARK,
  ellipsis,
  EmptyPanel,
  gutter,
  INK,
  LIGHT,
  Panel,
  PAPER,
  Pill,
  SectionLabel,
} from './kit';

const MINUTES_PER_DAY = 24 * 60;
const DEFAULT_FIRST_HOUR = 8;
const DEFAULT_LAST_HOUR = 18;
const BODY_PAD_Y = 10;
const STRIP_HEIGHT = 46;
const STRIP_GAP = 10;
const ALL_DAY_HEIGHT = 28;
const NOW_LINE_HEIGHT = 24;
const FULL_ROW = 48;
const COMPACT_ROW = 28;
const FOOTER_HEIGHT = 54;
const COMING_UP_MIN = 100;

type EventState = 'past' | 'ongoing' | 'next' | 'later';

interface TimedEvent {
  readonly event: AgendaEvent;
  readonly start: number;
  readonly end: number;
  readonly state: EventState;
}

export const calendarWidget: Widget = (data, size) => {
  const agenda = readAgenda(data);
  if (agenda === null || agenda.days.length === 0) {
    return <EmptyPanel label="Today" message="No calendar configured" size={size} />;
  }

  const [today, ...later] = agenda.days;
  const now = typeof agenda.asOfMinute === 'number' ? agenda.asOfMinute : null;
  const timed = timedEvents(today, now);
  const allDay = today.events.filter((event) => event.allDay);
  const innerWidth = size.width - gutter(size) * 2;
  const twoColumns = size.width >= 600 && size.height >= 320;
  const showStrip = size.width >= 400 && (size.height >= 320 || size.width >= 600);
  const compact = size.height <= 160 || size.width <= 200;
  const listWidth = twoColumns ? Math.round(innerWidth * 0.56) : innerWidth;
  const available =
    bodyHeight(size) -
    BODY_PAD_Y * 2 -
    (showStrip ? STRIP_HEIGHT + STRIP_GAP : 0) -
    (allDay.length > 0 ? ALL_DAY_HEIGHT : 0);

  return (
    <Panel
      label="Today"
      meta={size.width > 200 ? shortDateLabel(today.date) : null}
      size={size}
      padding={`${BODY_PAD_Y}px ${gutter(size)}px`}
    >
      {showStrip ? <DayStrip events={timed} now={now} width={innerWidth} /> : null}
      {allDay.length > 0 ? <AllDayRow events={allDay} narrow={size.width <= 200} /> : null}
      <div style={{ display: 'flex', flexGrow: 1, minHeight: 0, gap: 16 }}>
        <TodayList
          events={timed}
          now={now}
          width={listWidth}
          height={available}
          compact={compact}
          narrow={size.width <= 200}
          later={twoColumns ? [] : later}
        />
        {twoColumns ? (
          <>
            <div style={{ display: 'flex', width: 2, flexShrink: 0, backgroundColor: INK }} />
            <ComingUp days={later} height={available} />
          </>
        ) : null}
      </div>
    </Panel>
  );
};

function timedEvents(day: AgendaDay, now: number | null): TimedEvent[] {
  const spans = day.events
    .filter((event) => !event.allDay)
    .map((event) => {
      const start = event.continues ? 0 : minuteOf(event.time);
      const length = Math.max(15, (event.end - event.start) / 60_000);
      return { event, start, end: Math.min(MINUTES_PER_DAY, start + length) };
    });
  let nextAssigned = false;
  return spans.map((span) => {
    if (now === null) {
      const state: EventState = nextAssigned ? 'later' : 'next';
      nextAssigned = true;
      return { ...span, state };
    }
    if (span.end <= now) {
      return { ...span, state: 'past' };
    }
    if (span.start <= now) {
      return { ...span, state: 'ongoing' };
    }
    const state: EventState = nextAssigned ? 'later' : 'next';
    nextAssigned = true;
    return { ...span, state };
  });
}

function TodayList({
  events,
  now,
  width,
  height,
  compact,
  narrow,
  later,
}: {
  events: readonly TimedEvent[];
  now: number | null;
  width: number;
  height: number;
  compact: boolean;
  narrow: boolean;
  later: readonly AgendaDay[];
}) {
  const tomorrow = later[0] ?? null;
  const rowHeight = compact ? COMPACT_ROW : FULL_ROW;
  const live = events.filter((entry) => entry.state !== 'past');
  const past = events.filter((entry) => entry.state === 'past');
  const nowLine = now !== null && events.length > 0 && !narrow && !compact ? NOW_LINE_HEIGHT : 0;
  const needed = live.length * rowHeight + nowLine + (live.length === 0 ? 34 : 0);
  const footer = tomorrow !== null && needed + FOOTER_HEIGHT <= height;
  const capacity = Math.max(
    1,
    Math.floor((height - nowLine - (footer ? FOOTER_HEIGHT : 0)) / rowHeight),
  );
  const shownLive = live.slice(0, capacity);
  const room = capacity - shownLive.length;
  const shownPast = room > 0 ? past.slice(Math.max(0, past.length - room)) : [];
  const used =
    (shownLive.length + shownPast.length) * rowHeight +
    nowLine +
    (events.length === 0 || live.length === 0 ? 34 : 0);
  const leftover = height - used;
  const comingUp = later.length > 0 && leftover >= COMING_UP_MIN;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width, flexShrink: 0, minHeight: 0 }}>
      {events.length === 0 ? (
        <Quiet text="Nothing scheduled" />
      ) : (
        <>
          {shownPast.map((entry) => (
            <EventRow key={key(entry)} entry={entry} compact={compact} narrow={narrow} />
          ))}
          {nowLine > 0 ? <NowLine /> : null}
          {shownLive.map((entry) => (
            <EventRow key={key(entry)} entry={entry} compact={compact} narrow={narrow} />
          ))}
          {live.length === 0 ? <Quiet text="Nothing else today" /> : null}
        </>
      )}
      {comingUp ? (
        <div
          style={{
            display: 'flex',
            flexShrink: 0,
            marginTop: 8,
            paddingTop: 2,
            borderTop: `3px solid ${INK}`,
          }}
        >
          <ComingUp days={later} height={leftover - 18} />
        </div>
      ) : footer && tomorrow !== null ? (
        <Footer day={tomorrow} />
      ) : null}
    </div>
  );
}

function EventRow({
  entry,
  compact,
  narrow,
}: {
  entry: TimedEvent;
  compact: boolean;
  narrow: boolean;
}) {
  const { event, state } = entry;
  const past = state === 'past';
  const fontSize = compact ? (narrow ? 15 : 17) : 20;
  const pill =
    narrow || past || state === 'later' ? null : state === 'ongoing' ? (
      <Pill inverse={false} small={compact}>
        On now
      </Pill>
    ) : (
      <Pill small={compact}>Next</Pill>
    );
  return (
    <div
      style={{
        display: 'flex',
        flexShrink: 0,
        height: compact ? COMPACT_ROW : FULL_ROW,
        alignItems: compact ? 'center' : 'flex-start',
        paddingTop: compact ? 0 : 4,
        color: past ? DARK : INK,
      }}
    >
      <span
        style={{
          width: narrow ? 50 : compact ? 60 : 72,
          flexShrink: 0,
          fontSize,
          fontWeight: 800,
        }}
      >
        {event.continues ? 'cont.' : event.time}
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              ...ellipsis,
              flexShrink: 1,
              minWidth: 0,
              fontSize,
              fontWeight: past ? 400 : narrow && state === 'next' ? 800 : 600,
            }}
          >
            {event.title}
          </span>
          {pill}
        </div>
        {compact ? null : (
          <span style={{ ...ellipsis, fontSize: 14, color: DARK }}>
            {duration(entry.end - entry.start)} · {event.calendar}
          </span>
        )}
      </div>
    </div>
  );
}

function NowLine() {
  return (
    <div style={{ display: 'flex', flexShrink: 0, alignItems: 'center', height: NOW_LINE_HEIGHT }}>
      <Pill small>Now</Pill>
      <div style={{ display: 'flex', flexGrow: 1, height: 3, backgroundColor: INK }} />
    </div>
  );
}

function Quiet({ text }: { text: string }) {
  return (
    <span style={{ display: 'flex', flexShrink: 0, padding: '6px 0', fontSize: 17, color: DARK }}>
      {text}
    </span>
  );
}

function Footer({ day }: { day: AgendaDay }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        marginTop: 'auto',
        paddingTop: 7,
        borderTop: `3px solid ${INK}`,
      }}
    >
      <SectionLabel>{day.label}</SectionLabel>
      <span style={{ ...ellipsis, fontSize: 16, marginTop: 3 }}>{daySummary(day)}</span>
    </div>
  );
}

function ComingUp({ days, height }: { days: readonly AgendaDay[]; height: number }) {
  const lines: { kind: 'day' | 'event' | 'none'; text: string; time?: string }[] = [];
  for (const day of days) {
    lines.push({ kind: 'day', text: day.label });
    if (day.events.length === 0) {
      lines.push({ kind: 'none', text: 'Nothing scheduled' });
    }
    for (const event of day.events) {
      lines.push({
        kind: 'event',
        text: event.title,
        time: event.allDay ? 'All day' : event.continues ? 'cont.' : event.time,
      });
    }
  }
  const shown: typeof lines = [];
  let used = 0;
  for (const line of lines) {
    const cost = line.kind === 'day' ? 30 : 26;
    if (used + cost > height) {
      break;
    }
    shown.push(line);
    used += cost;
  }
  while (shown.length > 0 && shown[shown.length - 1]!.kind === 'day') {
    shown.pop();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minWidth: 0 }}>
      {shown.map((line, index) =>
        line.kind === 'day' ? (
          <div
            key={`d-${index}`}
            style={{ display: 'flex', height: 30, alignItems: 'flex-end', paddingBottom: 4 }}
          >
            <SectionLabel>{line.text}</SectionLabel>
          </div>
        ) : (
          <div
            key={`e-${index}`}
            style={{
              display: 'flex',
              height: 26,
              alignItems: 'center',
              fontSize: 16,
              color: line.kind === 'none' ? DARK : INK,
            }}
          >
            {line.time === undefined ? null : (
              <span style={{ width: 66, flexShrink: 0, fontWeight: 800, fontSize: 14 }}>
                {line.time}
              </span>
            )}
            <span style={{ ...ellipsis, flexShrink: 1, minWidth: 0, fontWeight: 600 }}>
              {line.text}
            </span>
          </div>
        ),
      )}
    </div>
  );
}

function AllDayRow({ events, narrow }: { events: readonly AgendaEvent[]; narrow: boolean }) {
  return (
    <div
      style={{
        display: 'flex',
        flexShrink: 0,
        height: ALL_DAY_HEIGHT,
        alignItems: 'flex-start',
        gap: 6,
        overflow: 'hidden',
      }}
    >
      {events.map((event, index) => (
        <span
          key={`${event.title}-${index}`}
          style={{
            ...ellipsis,
            flexShrink: narrow ? 1 : 0,
            minWidth: 0,
            padding: '1px 8px',
            border: `2px solid ${INK}`,
            borderRadius: 4,
            fontSize: 14,
            fontWeight: 600,
          }}
        >
          {event.title}
        </span>
      ))}
    </div>
  );
}

function DayStrip({
  events,
  now,
  width,
}: {
  events: readonly TimedEvent[];
  now: number | null;
  width: number;
}) {
  const firstHour = Math.max(
    0,
    Math.min(DEFAULT_FIRST_HOUR, ...events.map((entry) => Math.floor(entry.start / 60))),
  );
  const lastHour = Math.min(
    24,
    Math.max(DEFAULT_LAST_HOUR, ...events.map((entry) => Math.ceil(entry.end / 60))),
  );
  const span = (lastHour - firstHour) * 60;
  const x = (minute: number) => ((minute - firstHour * 60) / span) * width;
  const perHour = width / (lastHour - firstHour);
  const step = perHour >= 44 ? 1 : perHour >= 22 ? 2 : 3;
  const labels: number[] = [];
  for (let hour = firstHour; hour <= lastHour; hour += step) {
    labels.push(hour);
  }
  const showNow = now !== null && now >= firstHour * 60 && now <= lastHour * 60;
  const barTop = 8;
  const barHeight = 22;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        width,
        height: STRIP_HEIGHT,
        marginBottom: STRIP_GAP,
      }}
    >
      <div
        style={{
          display: 'flex',
          position: 'relative',
          width,
          height: barTop + barHeight + 2,
          borderBottom: `2px solid ${INK}`,
        }}
      >
        {events.map((entry) => (
          <div
            key={key(entry)}
            style={{
              display: 'flex',
              position: 'absolute',
              left: x(entry.start),
              top: barTop,
              width: Math.max(6, x(entry.end) - x(entry.start)),
              height: barHeight,
              backgroundColor: entry.state === 'past' ? LIGHT : INK,
              border: `1px solid ${PAPER}`,
            }}
          />
        ))}
        {showNow ? (
          <>
            <div
              style={{
                display: 'flex',
                position: 'absolute',
                left: x(now) - 2.5,
                top: 2,
                width: 5,
                height: barTop + barHeight + 2,
                backgroundColor: PAPER,
              }}
            />
            <div
              style={{
                display: 'flex',
                position: 'absolute',
                left: x(now) - 1.5,
                top: 2,
                width: 3,
                height: barTop + barHeight + 2,
                backgroundColor: INK,
              }}
            />
            <div
              style={{
                display: 'flex',
                position: 'absolute',
                left: x(now) - 6,
                top: 0,
                width: 0,
                height: 0,
                borderLeft: '6px solid transparent',
                borderRight: '6px solid transparent',
                borderTop: `8px solid ${INK}`,
              }}
            />
          </>
        ) : null}
      </div>
      <div style={{ display: 'flex', position: 'relative', width, height: 14 }}>
        {labels.map((hour) => (
          <span
            key={hour}
            style={{
              display: 'flex',
              position: 'absolute',
              top: 1,
              left: Math.min(width - 16, Math.max(0, x(hour * 60) - 8)),
              fontSize: 11,
              fontWeight: 600,
              color: DARK,
            }}
          >
            {String(hour % 24).padStart(2, '0')}
          </span>
        ))}
      </div>
    </div>
  );
}

function daySummary(day: AgendaDay): string {
  if (day.events.length === 0) {
    return 'Nothing scheduled';
  }
  return day.events
    .map((event) =>
      event.allDay || event.continues ? event.title : `${event.time} ${event.title}`,
    )
    .join('  ·  ');
}

function duration(minutes: number): string {
  const rounded = Math.round(minutes);
  if (rounded < 60) {
    return `${rounded} min`;
  }
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

function key(entry: TimedEvent): string {
  return `${entry.event.title}-${entry.event.start}`;
}

function minuteOf(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return 0;
  }
  return hour * 60 + minute;
}

function readAgenda(data: WidgetData): CalendarAgenda | null {
  const sources = (data as Record<string, unknown>).sources;
  if (typeof sources !== 'object' || sources === null) {
    return null;
  }
  const value = (sources as Record<string, unknown>)[CALENDAR_SOURCE_ID];
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const agenda = value as CalendarAgenda;
  return Array.isArray(agenda.days) ? agenda : null;
}
