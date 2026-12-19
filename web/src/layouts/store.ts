/**
 * The layout store (web/SPEC.md → Layout).
 *
 * A deep module behind a small interface: layouts are arrangements of named
 * widgets. Devices own their own ordered list of layouts and dwells; the layout
 * editor writes layouts here.
 *
 * A stored layout holds widget *types*, not functions, so a rendered layout is
 * produced by resolving each type through the widget registry
 * ({@link toRenderLayout}). Everything is deterministic and takes the clock as
 * an argument, so tests stay off the wall clock.
 */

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

/** The dwell a device layout gets when it has no override: five minutes. */
export const DEFAULT_DWELL_SECONDS = 300;

/** A layout as the store reads and writes it. */
export interface LayoutRecord {
  readonly id: string;
  readonly name: string;
  readonly widgets: readonly StoredWidgetInstance[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** A layout to create; the id defaults to a random one. */
export interface NewLayout {
  readonly id?: string;
  readonly name: string;
  readonly widgets: readonly StoredWidgetInstance[];
}

/** Inserts a layout and returns it. */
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

/** Every layout, oldest first (ties broken by id, so the order is stable). */
export async function listLayouts(db: Db): Promise<LayoutRecord[]> {
  const rows = await db
    .select()
    .from(layouts)
    .orderBy(asc(layouts.createdAt), asc(layouts.id));
  return rows.map(toLayoutRecord);
}

/** One layout, or null when there is none with that id. */
export async function getLayout(
  db: Db,
  id: string,
): Promise<LayoutRecord | null> {
  const rows = await db.select().from(layouts).where(eq(layouts.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? null : toLayoutRecord(row);
}

/**
 * Updates a layout's name and/or widget instances, and returns it (or null when
 * there is none with that id). Only the fields given are touched; the layout
 * editor writes `widgets`, and the timestamp always advances.
 */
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

/**
 * A render layout for a stored one: each widget type is looked up in the
 * registry. Instances whose type is unknown are dropped, so a layout referencing
 * a widget this build doesn't have still renders its other widgets.
 *
 * It needs only the layout's id and widget instances, so the editor can render
 * a draft it has not saved yet through the same path.
 */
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
