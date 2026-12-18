/**
 * The layout and rotation store (web/SPEC.md → Layout, → Rotation).
 *
 * A deep module behind a small interface: layouts are arrangements of named
 * widgets, rotations are ordered lists of layouts, and each layout's place in a
 * rotation carries its own dwell. The device state machine reads rotations from
 * here; the Rotations screen writes them.
 *
 * A stored layout holds widget *types*, not functions, so a rendered layout is
 * produced by resolving each type through the widget registry
 * ({@link toRenderLayout}). Everything is deterministic and takes the clock as
 * an argument, so tests stay off the wall clock.
 */

import { randomUUID } from 'node:crypto';

import { and, asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import {
  layouts,
  rotationLayouts,
  rotations,
  type LayoutRow,
  type RotationRow,
} from '../db/schema';
import {
  widgetFor,
  type Layout,
  type WidgetInstance,
} from '../rendering';
import type { StoredWidgetInstance } from './types';

/** The dwell a layout gets in a rotation when it has no override: five minutes. */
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

/** One layout's place in a rotation, with the dwell it actually gets. */
export interface RotationEntry {
  readonly layoutId: string;
  readonly layoutName: string;
  readonly position: number;
  /** The override when set, otherwise {@link DEFAULT_DWELL_SECONDS}. */
  readonly dwellSeconds: number;
  /** The per-layout override; null when it uses the default. */
  readonly dwellOverride: number | null;
}

/** A rotation and its ordered layouts. */
export interface RotationRecord {
  readonly id: string;
  readonly name: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly entries: readonly RotationEntry[];
}

/** A rotation to create; the id defaults to a random one. */
export interface NewRotation {
  readonly id?: string;
  readonly name: string;
  readonly layoutIds: readonly string[];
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

/** Creates a rotation with `layoutIds` in order. */
export async function createRotation(
  db: Db,
  rotation: NewRotation,
  now: Date,
): Promise<RotationRecord> {
  const id = rotation.id ?? `rotation_${randomUUID()}`;
  await db.insert(rotations).values({
    id,
    name: rotation.name,
    createdAt: now,
    updatedAt: now,
  });
  if (rotation.layoutIds.length > 0) {
    await db.insert(rotationLayouts).values(
      rotation.layoutIds.map((layoutId, position) => ({
        rotationId: id,
        layoutId,
        position,
        dwellSeconds: null,
      })),
    );
  }
  const created = await getRotation(db, id);
  if (created === null) {
    throw new Error(`rotation ${id} was not stored`);
  }
  return created;
}

/** One rotation and its ordered layouts, or null when there is none. */
export async function getRotation(
  db: Db,
  id: string,
): Promise<RotationRecord | null> {
  const rows = await db
    .select()
    .from(rotations)
    .where(eq(rotations.id, id))
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  return { ...toRotationRecord(row), entries: await getRotationEntries(db, id) };
}

/** Every rotation, oldest first, with its ordered layouts. */
export async function listRotations(db: Db): Promise<RotationRecord[]> {
  const rows = await db
    .select()
    .from(rotations)
    .orderBy(asc(rotations.createdAt), asc(rotations.id));
  const entriesByRotation = await entriesForEveryRotation(db);
  return rows.map((row) => ({
    ...toRotationRecord(row),
    entries: entriesByRotation.get(row.id) ?? [],
  }));
}

/** A rotation's layouts, in order. Empty when the rotation has none. */
export async function getRotationEntries(
  db: Db,
  rotationId: string,
): Promise<RotationEntry[]> {
  const rows = await db
    .select({
      layoutId: rotationLayouts.layoutId,
      layoutName: layouts.name,
      position: rotationLayouts.position,
      dwellSeconds: rotationLayouts.dwellSeconds,
    })
    .from(rotationLayouts)
    .innerJoin(layouts, eq(layouts.id, rotationLayouts.layoutId))
    .where(eq(rotationLayouts.rotationId, rotationId))
    .orderBy(asc(rotationLayouts.position), asc(rotationLayouts.layoutId));
  return rows.map(toRotationEntry);
}

/**
 * The rotation a device uses when it has none of its own: the oldest. Null when
 * there are no rotations at all, in which case a device renders the hello
 * layout.
 */
export async function defaultRotationId(db: Db): Promise<string | null> {
  const rows = await db
    .select({ id: rotations.id })
    .from(rotations)
    .orderBy(asc(rotations.createdAt), asc(rotations.id))
    .limit(1);
  return rows[0]?.id ?? null;
}

/** Sets a rotation's layouts to `orderedLayoutIds`, in that order. */
export async function reorderRotation(
  db: Db,
  rotationId: string,
  orderedLayoutIds: readonly string[],
  now: Date,
): Promise<void> {
  for (const [position, layoutId] of orderedLayoutIds.entries()) {
    await db
      .update(rotationLayouts)
      .set({ position })
      .where(
        and(
          eq(rotationLayouts.rotationId, rotationId),
          eq(rotationLayouts.layoutId, layoutId),
        ),
      );
  }
  await db
    .update(rotations)
    .set({ updatedAt: now })
    .where(eq(rotations.id, rotationId));
}

/** Overrides one layout's dwell in a rotation, or clears it with null. */
export async function setLayoutDwell(
  db: Db,
  rotationId: string,
  layoutId: string,
  dwellSeconds: number | null,
  now: Date,
): Promise<void> {
  await db
    .update(rotationLayouts)
    .set({ dwellSeconds })
    .where(
      and(
        eq(rotationLayouts.rotationId, rotationId),
        eq(rotationLayouts.layoutId, layoutId),
      ),
    );
  await db
    .update(rotations)
    .set({ updatedAt: now })
    .where(eq(rotations.id, rotationId));
}

/** Renames a rotation. */
export async function renameRotation(
  db: Db,
  rotationId: string,
  name: string,
  now: Date,
): Promise<void> {
  await db
    .update(rotations)
    .set({ name, updatedAt: now })
    .where(eq(rotations.id, rotationId));
}

/** The rotation entries for every rotation, in one query (for {@link listRotations}). */
async function entriesForEveryRotation(
  db: Db,
): Promise<Map<string, RotationEntry[]>> {
  const rows = await db
    .select({
      rotationId: rotationLayouts.rotationId,
      layoutId: rotationLayouts.layoutId,
      layoutName: layouts.name,
      position: rotationLayouts.position,
      dwellSeconds: rotationLayouts.dwellSeconds,
    })
    .from(rotationLayouts)
    .innerJoin(layouts, eq(layouts.id, rotationLayouts.layoutId))
    .orderBy(asc(rotationLayouts.position), asc(rotationLayouts.layoutId));

  const byRotation = new Map<string, RotationEntry[]>();
  for (const row of rows) {
    const entries = byRotation.get(row.rotationId) ?? [];
    entries.push(toRotationEntry(row));
    byRotation.set(row.rotationId, entries);
  }
  return byRotation;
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

function toRotationRecord(row: RotationRow): Omit<RotationRecord, 'entries'> {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toRotationEntry(row: {
  layoutId: string;
  layoutName: string;
  position: number;
  dwellSeconds: number | null;
}): RotationEntry {
  return {
    layoutId: row.layoutId,
    layoutName: row.layoutName,
    position: row.position,
    dwellSeconds: row.dwellSeconds ?? DEFAULT_DWELL_SECONDS,
    dwellOverride: row.dwellSeconds,
  };
}
