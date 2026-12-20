import { dateKeyIn } from '../../calendar/timezone';
import { isTodoData, TODO_SOURCE_ID, type TodoItem, type TodoSection } from '../../todo';
import type { Widget, WidgetData, WidgetSize } from '../types';
import { BAND_HEIGHT, DARK, ellipsis, EmptyPanel, gutter, INK, LIGHT, PAPER, Panel, Pill } from './kit';

const BODY_PAD_Y = 10;
const COLUMN_GAP = 20;
const TWO_COLUMN_MIN_WIDTH = 500;
const SUMMARY_MIN_HEIGHT = 200;
const HEADER_HEIGHT = 30;
const SUMMARY_HEIGHT = 26;
const ITEM_HEIGHT = 32;
const FOOTER_HEIGHT = 26;

type Unit =
  | { readonly kind: 'header'; readonly text: string }
  | { readonly kind: 'summary'; readonly text: string }
  | { readonly kind: 'item'; readonly item: TodoItem };

export const todoWidget: Widget = (data, size, settings) => {
  const todo = readTodo(data);
  if (todo === null) {
    return <EmptyPanel label="To do" message="Add a sheet in Settings" size={size} />;
  }

  const filter = sectionFilter(settings);
  const sections =
    filter === null
      ? todo.sections
      : todo.sections.filter((section) =>
          section.name.toLowerCase().includes(filter),
        );
  const doneCount = sections.reduce(
    (total, section) => total + section.items.filter((item) => item.done).length,
    0,
  );
  const openCount = sections.reduce(
    (total, section) => total + section.items.filter((item) => !item.done).length,
    0,
  );
  if (!sections.some((section) => section.items.length > 0)) {
    return <EmptyPanel label="To do" message="Nothing to do" size={size} />;
  }

  const narrow = size.width <= 200;
  const today = dateKeyIn(new Date(), timezoneOf(data));
  const showSummary = filter === null && size.height >= SUMMARY_MIN_HEIGHT;
  const units = buildUnits(sections, todo.summary, showSummary);
  const columns = size.width > TWO_COLUMN_MIN_WIDTH ? 2 : 1;
  const capacity = size.height - BAND_HEIGHT - BODY_PAD_Y * 2 - FOOTER_HEIGHT;
  const { placed, hiddenItems } = packUnits(units, columns, capacity);
  const visible = placed.filter((column) => column.length > 0);
  const label = filter === null || sections.length !== 1 ? 'To do' : sections[0]!.name;

  return (
    <Panel
      label={label}
      meta={narrow ? `${openCount} open` : `${openCount} open · ${doneCount} done`}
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
        <span>{narrow ? '' : `${doneCount} done`}</span>
      </div>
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
          alignItems: 'flex-end',
          paddingBottom: 4,
          flexShrink: 0,
          fontSize: 12,
          fontWeight: 800,
          letterSpacing: 1.4,
          textTransform: 'uppercase',
          ...ellipsis,
        }}
      >
        {unit.text}
      </div>
    );
  }
  if (unit.kind === 'summary') {
    return (
      <div
        style={{
          display: 'flex',
          height: SUMMARY_HEIGHT,
          alignItems: 'center',
          flexShrink: 0,
          fontSize: 14,
          color: DARK,
          ...ellipsis,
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
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 16,
          height: 16,
          flexShrink: 0,
          border: `2px solid ${item.done ? LIGHT : INK}`,
          backgroundColor: item.done ? LIGHT : PAPER,
        }}
      />
      <div
        style={{
          display: 'flex',
          flexGrow: 1,
          flexShrink: 1,
          minWidth: 0,
          fontSize: narrow ? 15 : 18,
          fontWeight: item.done ? 400 : 600,
          color: item.done ? LIGHT : INK,
          textDecoration: item.done ? 'line-through' : 'none',
          ...ellipsis,
        }}
      >
        {label}
      </div>
      {overdue && due !== null ? <Pill small={narrow}>{narrow ? 'Late' : `Late · ${due}`}</Pill> : null}
      {meta === '' || narrow ? null : (
        <div style={{ display: 'flex', flexShrink: 0, fontSize: 13, color: item.done ? LIGHT : DARK }}>
          {meta}
        </div>
      )}
    </div>
  );
}

function buildUnits(
  sections: readonly TodoSection[],
  summary: string,
  showSummary: boolean,
): Unit[] {
  const units: Unit[] = [];
  sections.forEach((section, index) => {
    units.push({ kind: 'header', text: section.name });
    if (index === 0 && showSummary && summary !== '') {
      units.push({ kind: 'summary', text: summary });
    }
    const items = [...section.items].sort(
      (a, b) => Number(a.done) - Number(b.done),
    );
    for (const item of items) {
      units.push({ kind: 'item', item });
    }
  });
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

  for (const unit of units) {
    const unitHeight = heightOf(unit);
    if (column >= columns) {
      if (unit.kind === 'item') {
        hiddenItems += 1;
      }
      continue;
    }
    if (height + unitHeight > capacity) {
      column += 1;
      height = 0;
      if (column >= columns) {
        if (unit.kind === 'item') {
          hiddenItems += 1;
        }
        continue;
      }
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

function sectionFilter(
  settings: Readonly<Record<string, unknown>> | undefined,
): string | null {
  const value = settings?.section;
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim().toLowerCase()
    : null;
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
