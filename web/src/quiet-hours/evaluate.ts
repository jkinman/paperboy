import type { Db } from '../db/client';
import { readSettings, type QuietHoursSetting } from '../settings/settings';

export interface ZonedTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly minutes: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

interface WallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

function wallClock(timeZone: string, at: Date): WallClock {
  const parts = formatterFor(timeZone).formatToParts(at);
  const value = (type: string): number => {
    const part = parts.find((candidate) => candidate.type === type);
    return part === undefined ? 0 : Number(part.value);
  };
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour') % 24,
    minute: value('minute'),
    second: value('second'),
  };
}

function offsetMs(timeZone: string, at: Date): number {
  const wall = wallClock(timeZone, at);
  const asUtc = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
  );
  return asUtc - (at.getTime() - at.getMilliseconds());
}

export function readZonedTime(now: Date, timeZone: string): ZonedTime {
  const wall = wallClock(timeZone, now);
  return {
    year: wall.year,
    month: wall.month,
    day: wall.day,
    minutes: wall.hour * 60 + wall.minute,
  };
}

export function instantAtLocal(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  minutes: number,
): Date {
  const naive = Date.UTC(
    year,
    month - 1,
    day,
    Math.floor(minutes / 60),
    minutes % 60,
  );
  let instant = naive;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    instant = naive - offsetMs(timeZone, new Date(instant));
  }
  return new Date(instant);
}

export function quietHoursContains(
  setting: QuietHoursSetting,
  minutes: number,
): boolean {
  if (setting.startMinute === setting.endMinute) {
    return false;
  }
  if (setting.startMinute < setting.endMinute) {
    return minutes >= setting.startMinute && minutes < setting.endMinute;
  }
  return minutes >= setting.startMinute || minutes < setting.endMinute;
}

function quietHoursEndsAt(
  setting: QuietHoursSetting,
  zoned: ZonedTime,
  now: Date,
  timeZone: string,
): Date {
  let end = instantAtLocal(
    timeZone,
    zoned.year,
    zoned.month,
    zoned.day,
    setting.endMinute,
  );
  if (end.getTime() <= now.getTime()) {
    const nextDay = new Date(Date.UTC(zoned.year, zoned.month - 1, zoned.day + 1));
    end = instantAtLocal(
      timeZone,
      nextDay.getUTCFullYear(),
      nextDay.getUTCMonth() + 1,
      nextDay.getUTCDate(),
      setting.endMinute,
    );
  }
  return end;
}

export function quietHoursSecondsRemaining(
  setting: QuietHoursSetting,
  now: Date,
  timeZone: string,
): number | null {
  if (!setting.enabled) {
    return null;
  }
  const zoned = readZonedTime(now, timeZone);
  if (!quietHoursContains(setting, zoned.minutes)) {
    return null;
  }
  const endsAt = quietHoursEndsAt(setting, zoned, now, timeZone);
  return Math.max(1, Math.ceil((endsAt.getTime() - now.getTime()) / 1000));
}

export async function quietHoursNextPollSeconds(
  db: Db,
  now: Date,
): Promise<number | null> {
  const settings = await readSettings(db);
  return quietHoursSecondsRemaining(settings.quietHours, now, settings.timezone);
}
