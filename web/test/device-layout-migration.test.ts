/**
 * Device-owned layouts migration (ticket #114).
 *
 * The migration is tested against a database built from the committed
 * pre-#114 migrations, with existing devices, rotations, schedules and quiet
 * hours. Each device must inherit the layouts, order and dwells of the rotation
 * it currently resolves to at migration time; devices with no resolved rotation
 * start empty. Later startups must not repeat the backfill.
 */

import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import { closeDb, createInMemoryDb, type Db } from '../src/db/client';
import { MIGRATIONS_FOLDER, migrateDb } from '../src/db/migrate';
import { listDeviceLayouts } from '../src/device/layouts';
import {
  devices,
  layouts,
  quietHours,
  rotationLayouts,
  rotations,
  schedules,
  settings,
} from '../src/db/schema';
import { EVERY_DAY, WEEKDAYS } from '../src/schedule';

/** The migration index immediately before device-owned layouts (#114). */
const LAST_PRE_114_INDEX = 11;

const openDbs: Db[] = [];
const tempFolders: string[] = [];

async function preMigrationDb(): Promise<Db> {
  const folder = await mkdtemp(join(tmpdir(), 'paperboy-pre-114-'));
  tempFolders.push(folder);
  const metaDir = join(folder, 'meta');
  await mkdir(metaDir, { recursive: true });

  const journal = JSON.parse(
    await readFile(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: Array<{ idx: number; tag: string }> };
  const entries = journal.entries.filter(
    (entry) => entry.idx <= LAST_PRE_114_INDEX,
  );
  await writeFile(
    join(metaDir, '_journal.json'),
    JSON.stringify({ ...journal, entries }),
  );
  for (const entry of entries) {
    await copyFile(
      join(MIGRATIONS_FOLDER, `${entry.tag}.sql`),
      join(folder, `${entry.tag}.sql`),
    );
  }

  const db = createInMemoryDb();
  openDbs.push(db);
  await migrateDb(db, folder);
  return db;
}

afterEach(async () => {
  while (openDbs.length > 0) {
    await closeDb(openDbs.pop()!);
  }
  while (tempFolders.length > 0) {
    await rm(tempFolders.pop()!, { recursive: true, force: true });
  }
});

const T0 = new Date('2025-12-01T00:00:00.000Z');

async function seedLayout(db: Db, id: string): Promise<void> {
  await db.insert(layouts).values({
    id,
    name: id.toUpperCase(),
    widgets: [],
    createdAt: T0,
    updatedAt: T0,
  });
}

interface SeedRotation {
  readonly id: string;
  readonly createdAt: Date;
  readonly entries: ReadonlyArray<{
    readonly layoutId: string;
    readonly dwellSeconds: number | null;
  }>;
}

async function seedRotation(db: Db, rotation: SeedRotation): Promise<void> {
  await db.insert(rotations).values({
    id: rotation.id,
    name: rotation.id,
    createdAt: rotation.createdAt,
    updatedAt: rotation.createdAt,
  });
  if (rotation.entries.length > 0) {
    await db.insert(rotationLayouts).values(
      rotation.entries.map((entry, position) => ({
        rotationId: rotation.id,
        layoutId: entry.layoutId,
        position,
        dwellSeconds: entry.dwellSeconds,
      })),
    );
  }
}

async function seedDevice(
  db: Db,
  id: string,
  rotationId: string | null,
): Promise<void> {
  await db.insert(devices).values({
    id,
    name: id,
    tokenHash: `hash-${id}`,
    createdAt: T0,
    rotationId,
  });
}

interface ExpectedLayout {
  readonly layoutId: string;
  readonly position: number;
  readonly dwellSeconds: number;
  readonly dwellOverride: number | null;
}

async function deviceLayouts(
  db: Db,
  deviceId: string,
): Promise<ExpectedLayout[]> {
  const entries = await listDeviceLayouts(db, deviceId);
  return entries.map((entry) => ({
    layoutId: entry.layoutId,
    position: entry.position,
    dwellSeconds: entry.dwellSeconds,
    dwellOverride: entry.dwellOverride,
  }));
}

describe('device-owned layouts migration', () => {
  it('inherits the open schedule rotation for every device, preserving order, dwells and quiet hours', async () => {
    const db = await preMigrationDb();
    await seedLayout(db, 'a');
    await seedLayout(db, 'b');
    await seedLayout(db, 'c');
    await seedLayout(db, 'night');
    await seedRotation(db, {
      id: 'oldest',
      createdAt: new Date('2025-12-01T00:00:00.000Z'),
      entries: [{ layoutId: 'a', dwellSeconds: null }],
    });
    await seedRotation(db, {
      id: 'chosen',
      createdAt: new Date('2025-12-02T00:00:00.000Z'),
      entries: [
        { layoutId: 'b', dwellSeconds: 45 },
        { layoutId: 'c', dwellSeconds: null },
      ],
    });
    await seedRotation(db, {
      id: 'scheduled',
      createdAt: new Date('2025-12-03T00:00:00.000Z'),
      entries: [
        { layoutId: 'c', dwellSeconds: null },
        { layoutId: 'a', dwellSeconds: 120 },
        { layoutId: 'b', dwellSeconds: 15 },
      ],
    });
    await seedDevice(db, 'chosen-device', 'chosen');
    await seedDevice(db, 'default-device', null);
    await db.insert(schedules).values({
      id: 'weekdays',
      name: 'Weekdays',
      rotationId: 'scheduled',
      days: WEEKDAYS,
      startMinute: 8 * 60,
      endMinute: 18 * 60,
      createdAt: T0,
      updatedAt: T0,
    });
    // Quiet hours are open at migration time; they overlay the night layout
    // without changing which rotation a device resolves to.
    await db.insert(quietHours).values({
      id: 'night-window',
      name: 'Night',
      layoutId: 'night',
      days: EVERY_DAY,
      startMinute: 8 * 60 + 30,
      endMinute: 17 * 60,
      createdAt: T0,
      updatedAt: T0,
    });
    await db.insert(settings).values({
      id: 'app',
      timezone: 'UTC',
      units: 'metric',
      weatherLocation: null,
      budgets: '{}',
      updatedAt: T0,
    });

    await migrateDb(db, MIGRATIONS_FOLDER, {
      now: new Date('2026-01-05T09:00:00.000Z'),
    });

    const expected = [
      { layoutId: 'c', position: 0, dwellSeconds: 300, dwellOverride: null },
      { layoutId: 'a', position: 1, dwellSeconds: 120, dwellOverride: 120 },
      { layoutId: 'b', position: 2, dwellSeconds: 15, dwellOverride: 15 },
    ];
    expect(await deviceLayouts(db, 'chosen-device')).toEqual(expected);
    expect(await deviceLayouts(db, 'default-device')).toEqual(expected);
  });

  it('falls back to the chosen rotation, then the oldest, and leaves an empty chosen rotation empty', async () => {
    const db = await preMigrationDb();
    await seedLayout(db, 'a');
    await seedLayout(db, 'b');
    await seedLayout(db, 'c');
    await seedRotation(db, {
      id: 'oldest',
      createdAt: new Date('2025-12-01T00:00:00.000Z'),
      entries: [{ layoutId: 'a', dwellSeconds: null }],
    });
    await seedRotation(db, {
      id: 'chosen',
      createdAt: new Date('2025-12-02T00:00:00.000Z'),
      entries: [
        { layoutId: 'b', dwellSeconds: 60 },
        { layoutId: 'c', dwellSeconds: 90 },
      ],
    });
    await seedRotation(db, {
      id: 'empty',
      createdAt: new Date('2025-12-03T00:00:00.000Z'),
      entries: [],
    });
    await seedDevice(db, 'chosen-device', 'chosen');
    await seedDevice(db, 'default-device', null);
    await seedDevice(db, 'empty-device', 'empty');
    await db.insert(schedules).values({
      id: 'evening',
      name: 'Evening',
      rotationId: 'chosen',
      days: WEEKDAYS,
      startMinute: 18 * 60,
      endMinute: 22 * 60,
      createdAt: T0,
      updatedAt: T0,
    });
    await db.insert(quietHours).values({
      id: 'night-window',
      name: 'Night',
      layoutId: 'a',
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
      createdAt: T0,
      updatedAt: T0,
    });

    await migrateDb(db, MIGRATIONS_FOLDER, {
      now: new Date('2026-01-05T12:00:00.000Z'),
    });

    expect(await deviceLayouts(db, 'chosen-device')).toEqual([
      { layoutId: 'b', position: 0, dwellSeconds: 60, dwellOverride: 60 },
      { layoutId: 'c', position: 1, dwellSeconds: 90, dwellOverride: 90 },
    ]);
    expect(await deviceLayouts(db, 'default-device')).toEqual([
      { layoutId: 'a', position: 0, dwellSeconds: 300, dwellOverride: null },
    ]);
    expect(await deviceLayouts(db, 'empty-device')).toEqual([]);
    // Quiet hours survived the migration.
    const quietRows = await db.select().from(quietHours);
    expect(quietRows.map((row) => row.id)).toEqual(['night-window']);
  });

  it('starts devices with no rotation empty when no rotations exist', async () => {
    const db = await preMigrationDb();
    await seedDevice(db, 'no-rotation', null);

    await migrateDb(db, MIGRATIONS_FOLDER, {
      now: new Date('2026-01-05T12:00:00.000Z'),
    });

    expect(await deviceLayouts(db, 'no-rotation')).toEqual([]);
  });

  it('does not backfill devices added after the migration', async () => {
    const db = await preMigrationDb();
    await seedLayout(db, 'a');
    await seedRotation(db, {
      id: 'oldest',
      createdAt: T0,
      entries: [{ layoutId: 'a', dwellSeconds: null }],
    });
    await seedDevice(db, 'existing', null);

    await migrateDb(db, MIGRATIONS_FOLDER, {
      now: new Date('2026-01-05T12:00:00.000Z'),
    });
    await seedDevice(db, 'new-device', null);

    // Startup runs migrations again; it must not re-run the one-time backfill.
    await migrateDb(db, MIGRATIONS_FOLDER, {
      now: new Date('2026-01-05T12:00:00.000Z'),
    });

    expect(await deviceLayouts(db, 'existing')).toEqual([
      { layoutId: 'a', position: 0, dwellSeconds: 300, dwellOverride: null },
    ]);
    expect(await deviceLayouts(db, 'new-device')).toEqual([]);
  });

  it('starts a schedule-resolved device on the first inherited layout with a fresh dwell', async () => {
    const db = await preMigrationDb();
    await seedLayout(db, 'a');
    await seedLayout(db, 'b');
    await seedLayout(db, 'c');
    await seedRotation(db, {
      id: 'chosen',
      createdAt: T0,
      entries: [{ layoutId: 'a', dwellSeconds: null }],
    });
    await seedRotation(db, {
      id: 'scheduled',
      createdAt: new Date('2025-12-02T00:00:00.000Z'),
      entries: [
        { layoutId: 'b', dwellSeconds: null },
        { layoutId: 'c', dwellSeconds: null },
      ],
    });
    await db.insert(devices).values({
      id: 'stale-anchor',
      name: 'stale-anchor',
      tokenHash: 'hash-stale-anchor',
      createdAt: T0,
      rotationId: 'chosen',
      activeLayoutId: 'a',
      dwellStartedAt: new Date('2025-12-01T00:00:00.000Z'),
    });
    await db.insert(schedules).values({
      id: 'weekdays',
      name: 'Weekdays',
      rotationId: 'scheduled',
      days: WEEKDAYS,
      startMinute: 8 * 60,
      endMinute: 18 * 60,
      createdAt: T0,
      updatedAt: T0,
    });

    const migratedAt = new Date('2026-01-05T09:00:00.000Z');
    await migrateDb(db, MIGRATIONS_FOLDER, { now: migratedAt });

    expect(await deviceLayouts(db, 'stale-anchor')).toEqual([
      { layoutId: 'b', position: 0, dwellSeconds: 300, dwellOverride: null },
      { layoutId: 'c', position: 1, dwellSeconds: 300, dwellOverride: null },
    ]);
    const [device] = await db
      .select()
      .from(devices)
      .where(eq(devices.id, 'stale-anchor'));
    expect(device?.activeLayoutId).toBe('b');
    expect(device?.dwellStartedAt).toEqual(migratedAt);
  });
});
