import { dateKeyIn } from '../../calendar/timezone';
import {
  isTodoData,
  normaliseTodoUrl,
  TODO_SOURCE_ID,
  type TodoDocumentEntry,
  type TodoItem,
} from '../../todo';
import type { Widget, WidgetData, WidgetSize } from '../types';
import { BAND_HEIGHT, DARK, ellipsis, EmptyPanel, gutter, INK, PAPER, Panel, Pill, SectionLabel } from './kit';

const BODY_PAD_Y = 10;
const COLUMN_GAP = 20;
const TWO_COLUMN_MIN_WIDTH = 500;
const SUMMARY_MIN_HEIGHT = 120;
const HEADER_HEIGHT = 30;
const SUMMARY_HEIGHT = 44;
const ITEM_HEIGHT = 32;
const FOOTER_HEIGHT = 26;

export const TODO_PASTE_MESSAGE =
  "Paste a Google Doc or Sheet link in this widget's settings";

export const TODO_READING_MESSAGE = 'Reading the document…';

type Unit =
  | { readonly kind: 'header'; readonly text: string }
  | { readonly kind: 'summary'; readonly text: string }
  | { readonly kind: 'item'; readonly item: TodoItem };

export const todoWidget: Widget = (data, size, settings) => {
  const url = urlSetting(settings);
  if (url === null) {
    return <EmptyPanel label="Document" message={TODO_PASTE_MESSAGE} size={size} />;
  }

  const todo = readTodo(data);
  const entry = todo?.documents.find((document) => document.url === url) ?? null;
  if (entry === null) {
    return <EmptyPanel label="Document" message={TODO_READING_MESSAGE} size={size} />;
  }
  if (entry.error !== null && entry.sections.length === 0) {
    return <EmptyPanel label={entry.title || 'Document'} message={entry.error} size={size} />;
  }

  const doneCount = entry.sections.reduce(
    (total, section) => total + section.items.filter((item) => item.done).length,
    0,
  );
  const openCount = entry.sections.reduce(
    (total, section) => total + section.items.filter((item) => !item.done).length,
    0,
  );
  const narrow = size.width <= 200;
  const today = dateKeyIn(new Date(), timezoneOf(data));
  const showSummary = size.height >= SUMMARY_MIN_HEIGHT;
  const units = buildTodoUnits(entry, showSummary).slice(1);
  const columns = size.width > TWO_COLUMN_MIN_WIDTH ? 2 : 1;
  const body = size.height - BAND_HEIGHT - BODY_PAD_Y * 2;
  const unfooted = packUnits(units, columns, body);
  const footed = unfooted.hiddenItems > 0 || entry.error !== null;
  const { placed, hiddenItems } = footed ? packUnits(units, columns, body - FOOTER_HEIGHT) : unfooted;
  const visible = placed.filter((column) => column.length > 0);
  const label = entry.title || 'Document';

  return (
    <Panel
      label={label}
      meta={narrow ? null : doneCount > 0 ? `${openCount} open · ${doneCount} done` : `${openCount} open`}
      size={size}
      padding={`${BODY_PAD_Y}px ${gutter(size)}px`}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          gap: COLUMN_GAP,
          flexGrow: 1,
          flexShrink: 1,
          overflow: 'hidden',
        }}
      >
        {(visible.length > 0 ? visible : placed.slice(0, 1)).map((column, index) => (
          <div
            key={index}
            style={{
              display: 'flex',
              flexDirection: 'column',
              flexGrow: 1,
              flexBasis: 0,
              minWidth: 0,
              overflow: 'hidden',
              paddingLeft: index > 0 ? COLUMN_GAP : 0,
              borderLeft: index > 0 ? `2px solid ${INK}` : 'none',
            }}
          >
            {column.map((unit, unitIndex) => (
              <UnitView key={unitIndex} unit={unit} today={today} size={size} />
            ))}
          </div>
        ))}
      </div>
      {footed ? (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            height: FOOTER_HEIGHT,
            flexShrink: 0,
            borderTop: `2px solid ${INK}`,
            fontSize: 13,
            fontWeight: 600,
            color: DARK,
          }}
        >
          <span>{hiddenItems > 0 ? `+${hiddenItems} more` : ''}</span>
          {entry.error === null ? null : <span style={{ color: INK }}>Last update failed</span>}
        </div>
      ) : null}
    </Panel>
  );
};

function UnitView({ unit, today, size }: { unit: Unit; today: string; size: WidgetSize }) {
  if (unit.kind === 'header') {
    return (
      <div
        style={{
          display: 'flex',
          height: HEADER_HEIGHT,
          boxSizing: 'border-box',
          alignItems: 'flex-end',
          paddingBottom: 4,
          flexShrink: 0,
          overflow: 'hidden',
        }}
      >
        <SectionLabel>
          <span style={ellipsis}>{unit.text}</span>
        </SectionLabel>
      </div>
    );
  }
  if (unit.kind === 'summary') {
    return (
      <div
        style={{
          display: 'block',
          height: SUMMARY_HEIGHT,
          boxSizing: 'border-box',
          lineClamp: 2,
          overflow: 'hidden',
          flexShrink: 0,
          fontSize: 14,
          lineHeight: 1.35,
          paddingTop: 4,
          color: DARK,
        }}
      >
        {unit.text}
      </div>
    );
  }
  return <ItemView item={unit.item} today={today} size={size} />;
}

function ItemView({ item, today, size }: { item: TodoItem; today: string; size: WidgetSize }) {
  const narrow = size.width <= 200;
  const due = item.due === null ? null : shortDue(item.due);
  const overdue = item.due !== null && !item.done && item.due < today;
  const meta = [item.tag, item.who, overdue ? null : due]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
  const label =
    item.detail === null || item.detail === '' || narrow
      ? item.text
      : `${item.text} — ${item.detail}`;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row',
        height: ITEM_HEIGHT,
        alignItems: 'center',
        gap: narrow ? 8 : 10,
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <Checkbox done={item.done} />
      <div
        style={{
          display: 'flex',
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
          fontSize: narrow ? 15 : 18,
          fontWeight: item.done ? 400 : 600,
          color: item.done ? DARK : INK,
          textDecoration: item.done ? 'line-through' : 'none',
          ...ellipsis,
        }}
      >
        {label}
      </div>
      {overdue && due !== null ? <Pill small={narrow}>{narrow ? 'Late' : `Late · ${due}`}</Pill> : null}
      {meta === '' || narrow ? null : (
        <div style={{ display: 'flex', flexShrink: 0, fontSize: 13, color: DARK }}>
          {meta}
        </div>
      )}
    </div>
  );
}

function Checkbox({ done }: { done: boolean }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 16,
        height: 16,
        flexShrink: 0,
        border: `2px solid ${done ? DARK : INK}`,
        backgroundColor: done ? DARK : PAPER,
      }}
    >
      {done ? (
        <svg width="12" height="12" viewBox="0 0 12 12">
          <path d="M2 6.5 L5 9.5 L10.5 3" fill="none" stroke={PAPER} strokeWidth="2.4" />
        </svg>
      ) : null}
    </div>
  );
}

export function buildTodoUnits(
  entry: TodoDocumentEntry,
  showSummary: boolean,
): Unit[] {
  const units: Unit[] = [{ kind: 'header', text: entry.title }];
  if (showSummary && entry.summary !== '') {
    units.push({ kind: 'summary', text: entry.summary });
  }
  for (const section of entry.sections) {
    units.push({ kind: 'header', text: section.name });
    const items = [...section.items].sort(
      (a, b) => Number(a.done) - Number(b.done),
    );
    for (const item of items) {
      units.push({ kind: 'item', item });
    }
  }
  return units;
}

function packUnits(
  units: readonly Unit[],
  columns: number,
  capacity: number,
): { readonly placed: Unit[][]; readonly hiddenItems: number } {
  const placed: Unit[][] = Array.from({ length: columns }, () => []);
  let column = 0;
  let height = 0;
  let hiddenItems = 0;
  let section: string | null = null;

  for (const unit of units) {
    if (unit.kind === 'header') {
      section = unit.text;
    }
    const unitHeight = heightOf(unit);
    const needed = unit.kind === 'header' ? unitHeight + ITEM_HEIGHT : unitHeight;
    if (column < columns && height + needed > capacity) {
      column += 1;
      height = 0;
      if (column < columns && unit.kind === 'item' && section !== null) {
        placed[column]!.push({ kind: 'header', text: section });
        height += HEADER_HEIGHT;
      }
    }
    if (column >= columns) {
      if (unit.kind === 'item') {
        hiddenItems += 1;
      }
      continue;
    }
    placed[column]!.push(unit);
    height += unitHeight;
  }

  return { placed, hiddenItems };
}

function heightOf(unit: Unit): number {
  if (unit.kind === 'header') {
    return HEADER_HEIGHT;
  }
  if (unit.kind === 'summary') {
    return SUMMARY_HEIGHT;
  }
  return ITEM_HEIGHT;
}

function urlSetting(
  settings: Readonly<Record<string, unknown>> | undefined,
): string | null {
  const value = settings?.url;
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }
  return normaliseTodoUrl(value)?.url ?? null;
}

function timezoneOf(data: WidgetData): string {
  const settings = data.settings;
  if (typeof settings === 'object' && settings !== null) {
    const timezone = (settings as Record<string, unknown>).timezone;
    if (typeof timezone === 'string') {
      return timezone;
    }
  }
  return 'UTC';
}

function readTodo(data: WidgetData) {
  const sources = data.sources;
  if (typeof sources !== 'object' || sources === null) {
    return null;
  }
  const value = (sources as Record<string, unknown>)[TODO_SOURCE_ID];
  return isTodoData(value) ? value : null;
}

export function shortDue(due: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due);
  if (match === null) {
    return null;
  }
  const day = Number(match[3]);
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, day),
  );
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][
    date.getUTCDay()
  ];
  return `${weekday} ${day}`;
}
