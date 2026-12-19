import type { Db } from '../db/client';
import {
  WEEKDAY_LABELS,
  createQuietHours as createQuietHoursInStore,
  listQuietHours as listQuietHoursInStore,
  removeQuietHours as removeQuietHoursInStore,
  type DayMask,
  type TimeWindow,
} from '../quiet-hours';
import { listLayoutOptions } from './layouts';

export interface QuietHoursView extends TimeWindow {
  readonly id: string;
  readonly name: string;
  readonly layoutId: string;
  readonly layoutName: string;
}

export interface NewQuietHoursInput extends TimeWindow {
  readonly name: string;
  readonly layoutId: string;
}

export async function listQuietHoursViews(db: Db): Promise<QuietHoursView[]> {
  const [windows, layouts] = await Promise.all([
    listQuietHoursInStore(db),
    listLayoutOptions(db),
  ]);
  const names = new Map(layouts.map((layout) => [layout.id, layout.name]));
  return windows.map((window) =>
    toQuietHoursView(window, names.get(window.layoutId)),
  );
}

export async function createQuietHours(
  db: Db,
  input: NewQuietHoursInput,
  now: Date,
): Promise<QuietHoursView> {
  const window = await createQuietHoursInStore(
    db,
    {
      name: input.name,
      layoutId: input.layoutId,
      days: input.days,
      startMinute: input.startMinute,
      endMinute: input.endMinute,
    },
    now,
  );
  const layout = (await listLayoutOptions(db)).find(
    (candidate) => candidate.id === window.layoutId,
  );
  return toQuietHoursView(window, layout?.name);
}

function toQuietHoursView(
  window: TimeWindow & { readonly id: string; readonly name: string; readonly layoutId: string },
  layoutName: string | undefined,
): QuietHoursView {
  return {
    id: window.id,
    name: window.name,
    layoutId: window.layoutId,
    layoutName: layoutName ?? 'Unknown layout',
    days: window.days,
    startMinute: window.startMinute,
    endMinute: window.endMinute,
  };
}

export async function removeQuietHours(db: Db, id: string): Promise<boolean> {
  return removeQuietHoursInStore(db, id);
}

export function parseTimeOfDay(raw: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (match === null) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    return null;
  }
  return hour * 60 + minute;
}

export function formatTimeOfDay(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function describeTimeWindow(window: TimeWindow): string {
  const days = WEEKDAY_LABELS.filter(
    (_label, day) => (window.days & (1 << day)) !== 0,
  );
  const dayLabel =
    days.length === 7 ? 'Every day' : days.length === 0 ? 'No days' : days.join(', ');
  return `${dayLabel} ${formatTimeOfDay(window.startMinute)}–${formatTimeOfDay(
    window.endMinute,
  )}`;
}

export function parseDays(values: readonly string[]): DayMask {
  let days = 0;
  for (const value of values) {
    const day = Number(value);
    if (Number.isInteger(day) && day >= 0 && day <= 6) {
      days |= 1 << day;
    }
  }
  return days;
}
