/**
 * A small ICS (RFC 5545) reader (web/SPEC.md → Widgets → calendar).
 *
 * It reads what a personal calendar export contains: `VEVENT`s with a summary,
 * a `DTSTART` that is a date (all-day), a local date-time with a `TZID`, or a
 * UTC date-time, an optional `DTEND`/`DURATION`, and an optional `RRULE`. Lines
 * are unfolded, escaped text is unescaped, and nested components (`VALARM`) are
 * skipped. It does not touch the network and never validates the calendar as a
 * whole; the agenda decides which occurrences matter.
 */

import { parseRrule, type ParsedRrule } from './recurrence';
import type { WallTime } from './timezone';

/** A `DTSTART`/`DTEND`: either a calendar date or a wall clock in a zone. */
export type IcsStart =
  | { readonly kind: 'date'; readonly date: string }
  | { readonly kind: 'date-time'; readonly wall: WallTime; readonly tz: string };

/** One `VEVENT`, as far as the agenda needs it. */
export interface IcsEvent {
  readonly uid: string;
  readonly summary: string;
  /** The calendar the event came from, for display beside it. */
  readonly calendar: string;
  readonly start: IcsStart;
  readonly end: IcsStart | null;
  /** From a `DURATION`, when the event has no `DTEND`. */
  readonly durationMs: number | null;
  readonly durationDays: number | null;
  readonly rrule: ParsedRrule | null;
}

interface IcsProperty {
  readonly name: string;
  readonly params: Readonly<Record<string, string>>;
  readonly value: string;
}

interface IcsComponent {
  readonly name: string;
  readonly properties: IcsProperty[];
  readonly components: IcsComponent[];
}

/**
 * Reads every `VEVENT` in an ICS document. `defaultTimezone` interprets a
 * floating date-time (one with neither `TZID` nor a trailing `Z`).
 */
export function parseIcsEvents(
  ics: string,
  defaultTimezone: string,
  calendarName: string,
): IcsEvent[] {
  const roots = parseComponents(unfold(ics));
  const calendar =
    findProperty(roots, 'X-WR-CALNAME')?.value ||
    calendarName ||
    'Calendar';

  const events: IcsEvent[] = [];
  for (const component of collect(roots, 'VEVENT')) {
    const event = readEvent(component, defaultTimezone, calendar);
    if (event !== null) {
      events.push(event);
    }
  }
  return events;
}

function readEvent(
  component: IcsComponent,
  defaultTimezone: string,
  calendar: string,
): IcsEvent | null {
  if (property(component, 'STATUS')?.value.toUpperCase() === 'CANCELLED') {
    return null;
  }

  const startProperty = property(component, 'DTSTART');
  if (startProperty === undefined) {
    return null;
  }
  const start = readStart(startProperty, defaultTimezone);
  if (start === null) {
    return null;
  }

  const endProperty = property(component, 'DTEND');
  const duration = readDuration(property(component, 'DURATION')?.value);
  const ruleProperty = property(component, 'RRULE');

  return {
    uid: property(component, 'UID')?.value ?? '',
    summary: unescapeText(property(component, 'SUMMARY')?.value ?? 'Untitled'),
    calendar,
    start,
    end: endProperty === undefined ? null : readStart(endProperty, defaultTimezone),
    durationMs: duration.ms,
    durationDays: duration.days,
    rrule: ruleProperty === undefined ? null : parseRrule(ruleProperty.value),
  };
}

function readStart(property: IcsProperty, defaultTimezone: string): IcsStart | null {
  const value = property.value.trim();
  if ((property.params.VALUE ?? '').toUpperCase() === 'DATE' || /^\d{8}$/.test(value)) {
    if (!/^\d{8}$/.test(value)) {
      return null;
    }
    return {
      kind: 'date',
      date: `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`,
    };
  }

  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(value);
  if (match === null) {
    return null;
  }
  const wall: WallTime = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6]),
  };
  const tz = match[7] ? 'UTC' : (property.params.TZID ?? defaultTimezone);
  return { kind: 'date-time', wall, tz };
}

/** A `DURATION` value (`P1D`, `PT1H30M`), as whole days and/or milliseconds. */
function readDuration(value: string | undefined): { days: number; ms: number } {
  if (value === undefined) {
    return { days: 0, ms: 0 };
  }
  const match =
    /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(value.trim());
  if (match === null) {
    return { days: 0, ms: 0 };
  }
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  return {
    days,
    ms: ((hours * 60 + minutes) * 60 + seconds) * 1000,
  };
}

/** Splits folded lines and rejoins them (RFC 5545 §3.1). */
function unfold(ics: string): string[] {
  const raw = ics.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const lines: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
  }
  return lines;
}

function parseComponents(lines: readonly string[]): IcsComponent[] {
  const roots: IcsComponent[] = [];
  const stack: IcsComponent[] = [];

  for (const line of lines) {
    const parsed = parseContentLine(line);
    if (parsed === null) {
      continue;
    }
    if (parsed.name === 'BEGIN') {
      const component: IcsComponent = {
        name: parsed.value.trim().toUpperCase(),
        properties: [],
        components: [],
      };
      const parent = stack[stack.length - 1];
      if (parent === undefined) {
        roots.push(component);
      } else {
        parent.components.push(component);
      }
      stack.push(component);
    } else if (parsed.name === 'END') {
      stack.pop();
    } else {
      stack[stack.length - 1]?.properties.push(parsed);
    }
  }

  return roots;
}

function parseContentLine(line: string): IcsProperty | null {
  let inQuotes = false;
  let colon = -1;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      inQuotes = !inQuotes;
    } else if (character === ':' && !inQuotes) {
      colon = index;
      break;
    }
  }
  if (colon < 0) {
    return null;
  }

  const segments = splitOutsideQuotes(line.slice(0, colon), ';');
  const name = (segments[0] ?? '').toUpperCase();
  const params: Record<string, string> = {};
  for (const segment of segments.slice(1)) {
    const eq = segment.indexOf('=');
    if (eq < 0) {
      continue;
    }
    let value = segment.slice(eq + 1);
    if (value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    params[segment.slice(0, eq).toUpperCase()] = value;
  }
  return { name, params, value: line.slice(colon + 1) };
}

function splitOutsideQuotes(text: string, separator: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;
  for (const character of text) {
    if (character === '"') {
      inQuotes = !inQuotes;
      current += character;
    } else if (character === separator && !inQuotes) {
      parts.push(current);
      current = '';
    } else {
      current += character;
    }
  }
  parts.push(current);
  return parts;
}

function unescapeText(value: string): string {
  let out = '';
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character !== '\\' || index + 1 >= value.length) {
      out += character;
      continue;
    }
    const next = value[(index += 1)];
    if (next === 'n' || next === 'N') {
      out += '\n';
    } else {
      out += next;
    }
  }
  return out;
}

function collect(components: readonly IcsComponent[], name: string): IcsComponent[] {
  const found: IcsComponent[] = [];
  for (const component of components) {
    if (component.name === name) {
      found.push(component);
    }
    found.push(...collect(component.components, name));
  }
  return found;
}

function property(component: IcsComponent, name: string): IcsProperty | undefined {
  return component.properties.find((candidate) => candidate.name === name);
}

function findProperty(
  components: readonly IcsComponent[],
  name: string,
): IcsProperty | undefined {
  for (const component of components) {
    const found = property(component, name);
    if (found !== undefined) {
      return found;
    }
    const nested = findProperty(component.components, name);
    if (nested !== undefined) {
      return nested;
    }
  }
  return undefined;
}
