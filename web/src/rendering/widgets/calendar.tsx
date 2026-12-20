/**
 * The calendar widget (web/SPEC.md → Widgets → calendar: "Agenda for today and
 * the next few days").
 *
 * A pure function of the agenda the calendar source stored: the module that
 * fetched and merged the ICS feeds already built the days, ordered the events
 * and put their times in the Settings timezone, so this only lays that out. No
 * clock, no fetching, no locale — the same data renders the same pixels.
 */

import { CALENDAR_SOURCE_ID } from '../../calendar/constants';
import { shortDateLabel } from '../../calendar/agenda';
import type { AgendaDay, AgendaEvent, CalendarAgenda } from '../../calendar';
import type { Widget, WidgetData, WidgetSize } from '../types';

const MUTED = '#555555';
const BLOCK_FILL = '#b4b4b4';
const RULE = '#b4b4b4';
const PADDING = 20;
const GAP = 20;
const MINUTES_PER_DAY = 24 * 60;
const DEFAULT_FIRST_HOUR = 8;
const DEFAULT_LAST_HOUR = 18;
const HOUR_LABEL_WIDTH = 28;
const MIN_BLOCK_HEIGHT = 13;
const BLOCK_GAP = 4;
const SIDE_BY_SIDE_MIN_WIDTH = 400;
const STACKED_MIN_HEIGHT = 320;

type Arrangement = 'side' | 'stacked' | 'list';

function arrangementFor(size: WidgetSize): Arrangement {
  if (size.height < STACKED_MIN_HEIGHT) {
    return 'list';
  }
  return size.width >= SIDE_BY_SIDE_MIN_WIDTH ? 'side' : 'stacked';
}

export const calendarWidget: Widget = (data, size) => {
  const agenda = readAgenda(data);
  if (agenda === null || agenda.days.length === 0) {
    return (
      <div style={{ ...frame, justifyContent: 'center', alignItems: 'center' }}>
        <span style={{ fontSize: 22, color: MUTED }}>No calendar configured</span>
      </div>
    );
  }

  const [today] = agenda.days;
  const arrangement = arrangementFor(size);
  const innerWidth = size.width - PADDING * 2;
  const innerHeight = size.height - PADDING * 2;

  if (arrangement === 'list') {
    return (
      <div style={frame}>
        <AgendaList days={agenda.days} />
      </div>
    );
  }

  if (arrangement === 'side') {
    const timelineWidth = Math.round((innerWidth - GAP) * (size.width >= 600 ? 0.48 : 0.5));
    return (
      <div style={{ ...frame, flexDirection: 'row', gap: GAP }}>
        <DayTimeline day={today} width={timelineWidth} height={innerHeight} />
        <div style={{ display: 'flex', width: 2, backgroundColor: '#000000' }} />
        <div style={{ display: 'flex', flexGrow: 1, flexShrink: 1, overflow: 'hidden' }}>
          <AgendaList days={agenda.days.slice(1)} />
        </div>
      </div>
    );
  }

  const timelineHeight = Math.round((innerHeight - GAP) * 0.55);
  return (
    <div style={{ ...frame, gap: GAP / 2 }}>
      <DayTimeline day={today} width={innerWidth} height={timelineHeight} />
      <div style={{ display: 'flex', height: 2, backgroundColor: '#000000' }} />
      <div style={{ display: 'flex', flexGrow: 1, flexShrink: 1, overflow: 'hidden' }}>
        <AgendaList days={agenda.days.slice(1)} />
      </div>
    </div>
  );
};

interface PlacedBlock {
  readonly event: AgendaEvent;
  readonly startMinute: number;
  readonly endMinute: number;
  readonly column: number;
  readonly columns: number;
}

function DayTimeline({
  day,
  width,
  height,
}: {
  day: AgendaDay;
  width: number;
  height: number;
}) {
  const allDay = day.events.filter((event) => event.allDay);
  const blocks = placeBlocks(day.events.filter((event) => !event.allDay));
  const firstHour = Math.min(
    DEFAULT_FIRST_HOUR,
    ...blocks.map((block) => Math.floor(block.startMinute / 60)),
  );
  const lastHour = Math.max(
    DEFAULT_LAST_HOUR,
    ...blocks.map((block) => Math.ceil(block.endMinute / 60)),
  );
  const headerHeight = 34;
  const allDayRowHeight = allDay.length > 0 ? 28 : 0;
  const gridTop = headerHeight + allDayRowHeight + 10;
  const gridHeight = Math.max(40, height - gridTop - 8);
  const pxPerMinute = gridHeight / ((lastHour - firstHour) * 60);
  const pxPerHour = pxPerMinute * 60;
  const labelEvery = pxPerHour >= 20 ? 1 : pxPerHour >= 10 ? 2 : 3;
  const blockLeft = HOUR_LABEL_WIDTH + 6;
  const blockArea = width - blockLeft;
  const hours: number[] = [];
  for (let hour = firstHour; hour <= lastHour; hour += 1) {
    hours.push(hour);
  }
  const y = (minute: number) => gridTop + (minute - firstHour * 60) * pxPerMinute;

  return (
    <div
      style={{
        display: 'flex',
        position: 'relative',
        width,
        height,
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width,
          display: 'flex',
          alignItems: 'baseline',
          gap: 10,
        }}
      >
        <span style={{ fontSize: 28, fontWeight: 600, lineHeight: 1 }}>{day.label}</span>
        {width >= 240 ? (
          <span style={{ fontSize: 18, color: MUTED }}>{shortDateLabel(day.date)}</span>
        ) : null}
      </div>
      {allDay.length > 0 ? (
        <div
          style={{
            position: 'absolute',
            top: headerHeight,
            left: 0,
            width,
            height: allDayRowHeight - 4,
            display: 'flex',
            gap: 6,
            overflow: 'hidden',
          }}
        >
          {allDay.map((event, index) => (
            <div
              key={`${event.title}-${index}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '0 8px',
                border: '2px solid #000000',
                borderRadius: 4,
                fontSize: 15,
                fontWeight: 600,
                flexShrink: 1,
                minWidth: 0,
                ...ellipsis,
              }}
            >
              {event.title}
            </div>
          ))}
        </div>
      ) : null}
      {hours.map((hour) => (
        <div
          key={`rule-${hour}`}
          style={{
            position: 'absolute',
            top: y(hour * 60),
            left: blockLeft,
            width: blockArea,
            height: 1,
            backgroundColor: RULE,
          }}
        />
      ))}
      {hours
        .filter((hour) => hour < lastHour && (hour - firstHour) % labelEvery === 0)
        .map((hour) => (
          <div
            key={`label-${hour}`}
            style={{
              position: 'absolute',
              top: y(hour * 60) - 8,
              left: 0,
              width: HOUR_LABEL_WIDTH,
              display: 'flex',
              justifyContent: 'flex-end',
              fontSize: 14,
              lineHeight: 1.1,
              color: MUTED,
            }}
          >
            {String(hour).padStart(2, '0')}
          </div>
        ))}
      {blocks.map((block, index) => {
        const top = y(block.startMinute);
        const blockHeight = Math.max(
          MIN_BLOCK_HEIGHT,
          (block.endMinute - block.startMinute) * pxPerMinute - BLOCK_GAP,
        );
        const columnWidth = blockArea / block.columns;
        const showTime = blockHeight >= 38;
        const compact = blockHeight < 22;
        return (
          <div
            key={`block-${index}`}
            style={{
              position: 'absolute',
              top: top + BLOCK_GAP / 2,
              left: blockLeft + block.column * columnWidth + 1,
              width: columnWidth - BLOCK_GAP,
              height: blockHeight,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: blockHeight < 26 ? 'center' : 'flex-start',
              padding: blockHeight < 26 ? '0 6px' : '3px 6px',
              boxSizing: 'border-box',
              backgroundColor: BLOCK_FILL,
              borderLeft: '4px solid #000000',
              borderRadius: 3,
              overflow: 'hidden',
            }}
          >
            <span
              style={{
                fontSize: compact ? 13 : 15,
                fontWeight: 600,
                lineHeight: 1.1,
                ...ellipsis,
              }}
            >
              {block.event.title}
            </span>
            {showTime ? (
              <span style={{ fontSize: 13, lineHeight: 1.2, whiteSpace: 'nowrap' }}>
                {`${clock(block.startMinute)}–${clock(block.endMinute)}`}
              </span>
            ) : null}
          </div>
        );
      })}
      {blocks.length === 0 ? (
        <div
          style={{
            position: 'absolute',
            top: gridTop,
            left: blockLeft,
            width: blockArea,
            height: gridHeight,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 20,
            color: MUTED,
          }}
        >
          <span style={{ backgroundColor: '#ffffff', padding: '2px 10px' }}>
            Nothing scheduled
          </span>
        </div>
      ) : null}
    </div>
  );
}

function placeBlocks(events: readonly AgendaEvent[]): PlacedBlock[] {
  const spans = events
    .map((event) => {
      const startMinute = event.continues ? 0 : minuteOf(event.time);
      const length = Math.max(15, (event.end - event.start) / 60_000);
      return {
        event,
        startMinute,
        endMinute: Math.min(MINUTES_PER_DAY, startMinute + length),
      };
    })
    .sort((a, b) => a.startMinute - b.startMinute || b.endMinute - a.endMinute);

  const placed: PlacedBlock[] = [];
  let cluster: { span: (typeof spans)[number]; column: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const columns = Math.max(1, ...cluster.map((entry) => entry.column + 1));
    for (const entry of cluster) {
      placed.push({ ...entry.span, column: entry.column, columns });
    }
    cluster = [];
  };

  for (const span of spans) {
    if (cluster.length > 0 && span.startMinute >= clusterEnd) {
      flush();
    }
    const taken = new Set(
      cluster
        .filter((entry) => entry.span.endMinute > span.startMinute)
        .map((entry) => entry.column),
    );
    let column = 0;
    while (taken.has(column)) {
      column += 1;
    }
    cluster.push({ span, column });
    clusterEnd = Math.max(clusterEnd, span.endMinute);
  }
  flush();
  return placed;
}

function AgendaList({ days }: { days: readonly AgendaDay[] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%' }}>
      {days.map((day) => (
        <div key={day.date} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 20, fontWeight: 600 }}>{day.label}</span>
          {day.events.length === 0 ? (
            <span style={{ fontSize: 17, color: MUTED }}>No events</span>
          ) : (
            day.events.map((event, index) => (
              <div
                key={`${event.date}-${index}`}
                style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}
              >
                <span
                  style={{ width: 62, flexShrink: 0, fontSize: 17, fontWeight: 600 }}
                >
                  {event.allDay ? 'All day' : event.continues ? 'cont.' : event.time}
                </span>
                <span
                  style={{
                    flexGrow: 1,
                    flexShrink: 1,
                    fontSize: 17,
                    ...ellipsis,
                  }}
                >
                  {event.title}
                </span>
              </div>
            ))
          )}
        </div>
      ))}
    </div>
  );
}

function minuteOf(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return 0;
  }
  return hour * 60 + minute;
}

function clock(minute: number): string {
  const wrapped = Math.round(minute) % MINUTES_PER_DAY;
  const hour = Math.floor(minute >= MINUTES_PER_DAY ? 24 : wrapped / 60);
  const rest = minute >= MINUTES_PER_DAY ? 0 : wrapped % 60;
  return `${String(hour).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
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

const ellipsis = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
} as const;

const frame = {
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  padding: PADDING,
  boxSizing: 'border-box',
  backgroundColor: '#ffffff',
  color: '#000000',
} as const;
