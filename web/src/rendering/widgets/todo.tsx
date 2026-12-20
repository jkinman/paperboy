import { dateKeyIn } from '../../calendar/timezone';
import { isTodoData, TODO_SOURCE_ID, type TodoItem, type TodoSection } from '../../todo';
import type { Widget, WidgetData, WidgetSize } from '../types';

const PADDING = 20;
const COLUMN_GAP = 24;
const TWO_COLUMN_MIN_WIDTH = 500;
const SUMMARY_MIN_HEIGHT = 200;
const HEADER_HEIGHT = 34;
const SUMMARY_HEIGHT = 26;
const ITEM_HEIGHT = 32;
const FOOTER_HEIGHT = 30;

type Unit =
  | { readonly kind: 'header'; readonly text: string }
  | { readonly kind: 'summary'; readonly text: string }
  | { readonly kind: 'item'; readonly item: TodoItem };

export const todoWidget: Widget = (data, size, settings) => {
  const todo = readTodo(data);
  if (todo === null) {
    return <Empty message="Add a sheet in Settings" />;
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
  if (!sections.some((section) => section.items.length > 0)) {
    return <Empty message="Nothing to do" />;
  }

  const today = dateKeyIn(new Date(), timezoneOf(data));
  const showSummary = filter === null && size.height >= SUMMARY_MIN_HEIGHT;
  const units = buildUnits(sections, todo.summary, showSummary);
  const columns = size.width > TWO_COLUMN_MIN_WIDTH ? 2 : 1;
  const capacity = size.height - PADDING * 2 - FOOTER_HEIGHT;
  const { placed, hiddenItems } = packUnits(units, columns, capacity);
  const visible = placed.filter((column) => column.length > 0);

  return (
    <div style={frame}>
      <div style={columnsRow}>
        {(visible.length > 0 ? visible : placed.slice(0, 1)).map(
          (column, index) => (
            <div key={index} style={columnStyle}>
              {column.map((unit, unitIndex) => (
                <UnitView key={unitIndex} unit={unit} today={today} />
              ))}
            </div>
          ),
        )}
      </div>
      <div style={footer}>
        <span style={footerText}>
          {hiddenItems > 0 ? `+${hiddenItems} more` : ''}
        </span>
        <span style={footerText}>{`${doneCount} done`}</span>
      </div>
    </div>
  );
};

function UnitView({ unit, today }: { unit: Unit; today: string }) {
  if (unit.kind === 'header') {
    return <div style={headerStyle}>{unit.text}</div>;
  }
  if (unit.kind === 'summary') {
    return <div style={summaryStyle}>{unit.text}</div>;
  }
  return <ItemView item={unit.item} today={today} />;
}

function ItemView({ item, today }: { item: TodoItem; today: string }) {
  const due = item.due === null ? null : shortDue(item.due);
  const overdue = item.due !== null && !item.done && item.due < today;
  const meta = [item.tag, item.who, due]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
  const label =
    item.detail === null || item.detail === ''
      ? item.text
      : `${item.text} — ${item.detail}`;

  return (
    <div style={itemRow}>
      <div
        style={{
          ...checkbox,
          backgroundColor: item.done ? '#000000' : '#ffffff',
        }}
      />
      <div
        style={{
          ...itemText,
          fontWeight: overdue ? 700 : 400,
        }}
      >
        {label}
      </div>
      {meta === '' ? null : <div style={itemMeta}>{meta}</div>}
    </div>
  );
}

function Empty({ message }: { message: string }) {
  return (
    <div style={{ ...frame, justifyContent: 'center', alignItems: 'center' }}>
      <span style={{ display: 'flex', fontSize: 22 }}>{message}</span>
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

const columnsRow = {
  display: 'flex',
  flexDirection: 'row',
  gap: COLUMN_GAP,
  flexGrow: 1,
  flexShrink: 1,
  overflow: 'hidden',
} as const;

const columnStyle = {
  display: 'flex',
  flexDirection: 'column',
  flexGrow: 1,
  flexBasis: 0,
  minWidth: 0,
  overflow: 'hidden',
} as const;

const footer = {
  display: 'flex',
  flexDirection: 'row',
  justifyContent: 'space-between',
  alignItems: 'center',
  height: FOOTER_HEIGHT,
  flexShrink: 0,
  borderTop: '2px solid #000000',
} as const;

const footerText = {
  display: 'flex',
  fontSize: 18,
} as const;

const headerStyle = {
  display: 'flex',
  height: HEADER_HEIGHT,
  alignItems: 'center',
  flexShrink: 0,
  fontSize: 22,
  fontWeight: 700,
  ...ellipsis,
} as const;

const summaryStyle = {
  display: 'flex',
  height: SUMMARY_HEIGHT,
  alignItems: 'center',
  flexShrink: 0,
  fontSize: 17,
  ...ellipsis,
} as const;

const itemRow = {
  display: 'flex',
  flexDirection: 'row',
  height: ITEM_HEIGHT,
  alignItems: 'center',
  gap: 10,
  flexShrink: 0,
  overflow: 'hidden',
} as const;

const checkbox = {
  display: 'flex',
  width: 16,
  height: 16,
  border: '2px solid #000000',
  flexShrink: 0,
} as const;

const itemText = {
  display: 'flex',
  flexGrow: 1,
  flexShrink: 1,
  minWidth: 0,
  fontSize: 19,
  ...ellipsis,
} as const;

const itemMeta = {
  display: 'flex',
  flexShrink: 0,
  fontSize: 16,
} as const;
