import { randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { layouts, type LayoutRow } from '../db/schema';
import {
  widgetFor,
  type Layout,
  type WidgetInstance,
} from '../rendering';
import type { StoredWidgetInstance } from './types';

export const DEFAULT_DWELL_SECONDS = 300;

export interface LayoutRecord {
  readonly id: string;
  readonly name: string;
  readonly widgets: readonly StoredWidgetInstance[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewLayout {
  readonly id?: string;
  readonly name: string;
  readonly widgets: readonly StoredWidgetInstance[];
}

export async function createLayout(
  db: Db,
  layout: NewLayout,
  now: Date,
): Promise<LayoutRecord> {
  const values = {
    id: layout.id ?? `layout_${randomUUID()}`,
    name: layout.name,
    widgets: [...layout.widgets],
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(layouts).values(values);
  return values;
}

export async function listLayouts(db: Db): Promise<LayoutRecord[]> {
  const rows = await db
    .select()
    .from(layouts)
    .orderBy(asc(layouts.createdAt), asc(layouts.id));
  return rows.map(toLayoutRecord);
}

export async function getLayout(
  db: Db,
  id: string,
): Promise<LayoutRecord | null> {
  const rows = await db.select().from(layouts).where(eq(layouts.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? null : toLayoutRecord(row);
}

export async function updateLayout(
  db: Db,
  id: string,
  patch: {
    readonly name?: string;
    readonly widgets?: readonly StoredWidgetInstance[];
  },
  now: Date,
): Promise<LayoutRecord | null> {
  const values: Partial<LayoutRow> = { updatedAt: now };
  if (patch.name !== undefined) {
    values.name = patch.name;
  }
  if (patch.widgets !== undefined) {
    values.widgets = [...patch.widgets];
  }
  await db.update(layouts).set(values).where(eq(layouts.id, id));
  return getLayout(db, id);
}

export function toRenderLayout(record: {
  readonly id: string;
  readonly widgets: readonly StoredWidgetInstance[];
}): Layout {
  const widgets = record.widgets.flatMap((stored): WidgetInstance[] => {
    const widget = widgetFor(stored.type);
    if (widget === null) {
      return [];
    }
    return [
      {
        id: stored.id,
        widget,
        type: stored.type,
        settings: stored.settings,
        box: stored.box,
        quantise: stored.quantise,
      },
    ];
  });
  return { id: record.id, widgets };
}

function toLayoutRecord(row: LayoutRow): LayoutRecord {
  return {
    id: row.id,
    name: row.name,
    widgets: row.widgets,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
