import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import { closeDb, createInMemoryDb, type Db } from '../src/db/client';
import { MIGRATIONS_FOLDER, migrateDb } from '../src/db/migrate';
import {
  deviceLayouts,
  devices,
  layouts,
  settings,
} from '../src/db/schema';

const POST_114_INDEX = 12;
const POST_QUIET_HOURS_INDEX = 14;

const openDbs: Db[] = [];
const tempFolders: string[] = [];

async function migratedTo(index: number): Promise<Db> {
  const folder = await mkdtemp(join(tmpdir(), 'paperboy-migration-'));
  tempFolders.push(folder);
  const metaDir = join(folder, 'meta');
  await mkdir(metaDir, { recursive: true });

  const journal = JSON.parse(
    await readFile(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: Array<{ idx: number; tag: string }> };
  const entries = journal.entries.filter((entry) => entry.idx <= index);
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

async function tableNames(db: Db): Promise<string[]> {
  const rows = await db.all<{ name: string }>(
    sql`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`,
  );
  return rows.map((row) => row.name);
}

async function columnNames(db: Db, table: string): Promise<string[]> {
  const rows = await db.all<{ name: string }>(
    sql`PRAGMA table_info(${sql.identifier(table)})`,
  );
  return rows.map((row) => row.name);
}

describe('retiring rotations and schedules migration', () => {
  it('preserves devices, layouts and device layouts while dropping the legacy model', async () => {
    const db = await migratedTo(POST_114_INDEX);
    const T0 = new Date('2025-12-01T00:00:00.000Z');

    await db.insert(layouts).values([
      { id: 'work', name: 'Work', widgets: [], createdAt: T0, updatedAt: T0 },
      { id: 'night', name: 'Night', widgets: [], createdAt: T0, updatedAt: T0 },
    ]);
    await db.insert(devices).values({
      id: 'desk',
      name: 'Desk',
      hwId: 'hw-desk',
      tokenHash: 'hash-desk',
      createdAt: T0,
      mode: 'cycling',
      activeLayoutId: 'work',
      dwellStartedAt: T0,
      badge: true,
    });
    await db.insert(deviceLayouts).values({
      deviceId: 'desk',
      layoutId: 'work',
      position: 0,
      dwellSeconds: 120,
    });

    await db.run(sql`INSERT INTO rotations (id, name, created_at, updated_at)
      VALUES ('legacy', 'Legacy', ${T0.getTime()}, ${T0.getTime()})`);
    await db.run(sql`UPDATE devices SET rotation_id = 'legacy' WHERE id = 'desk'`);
    await db.run(sql`INSERT INTO rotation_layouts
      (rotation_id, layout_id, position, dwell_seconds)
      VALUES ('legacy', 'work', 0, NULL)`);
    await db.run(sql`INSERT INTO schedules
      (id, name, rotation_id, days, start_minute, end_minute, created_at, updated_at)
      VALUES ('legacy', 'Legacy', 'legacy', 31, 480, 1080, ${T0.getTime()}, ${T0.getTime()})`);

    await migrateDb(db);

    const deviceRows = await db.select().from(devices);
    expect(deviceRows).toHaveLength(1);
    expect(deviceRows[0]).toMatchObject({
      id: 'desk',
      name: 'Desk',
      hwId: 'hw-desk',
      tokenHash: 'hash-desk',
      mode: 'cycling',
      activeLayoutId: 'work',
      badge: true,
    });
    expect(await db.select().from(layouts)).toHaveLength(2);
    expect(await db.select().from(deviceLayouts)).toEqual([
      {
        deviceId: 'desk',
        layoutId: 'work',
        position: 0,
        dwellSeconds: 120,
      },
    ]);

    const tables = await tableNames(db);
    expect(tables).not.toContain('rotations');
    expect(tables).not.toContain('rotation_layouts');
    expect(tables).not.toContain('schedules');
    expect(await columnNames(db, 'devices')).not.toContain('rotation_id');
  });

  it('migrates a fresh database cleanly with no legacy tables or columns', async () => {
    const db = createInMemoryDb();
    openDbs.push(db);

    await migrateDb(db);

    const tables = await tableNames(db);
    expect(tables).toContain('devices');
    expect(tables).toContain('layouts');
    expect(tables).toContain('device_layouts');
    expect(tables).not.toContain('quiet_hours');
    expect(tables).not.toContain('rotations');
    expect(tables).not.toContain('rotation_layouts');
    expect(tables).not.toContain('schedules');
    expect(await columnNames(db, 'devices')).not.toContain('rotation_id');
  });
});

describe('quiet hours settings migration', () => {
  it('carries the first existing window into the settings row and drops the table', async () => {
    const db = await migratedTo(POST_QUIET_HOURS_INDEX);
    const T0 = new Date('2025-12-01T00:00:00.000Z');

    await db.run(sql`INSERT INTO settings
      (id, timezone, units, weather_location, budgets, updated_at)
      VALUES ('app', 'Europe/London', 'metric', NULL, '{}', ${T0.getTime()})`);
    await db.run(sql`INSERT INTO layouts (id, name, widgets, created_at, updated_at)
      VALUES ('work', 'Work', '[]', ${T0.getTime()}, ${T0.getTime()})`);
    await db.run(sql`INSERT INTO quiet_hours
      (id, name, layout_id, days, start_minute, end_minute, created_at, updated_at)
      VALUES ('later', 'Late', 'work', 127, 60, 420, ${T0.getTime() + 1000}, ${T0.getTime() + 1000})`);
    await db.run(sql`INSERT INTO quiet_hours
      (id, name, layout_id, days, start_minute, end_minute, created_at, updated_at)
      VALUES ('first', 'Night', 'work', 127, 1380, 360, ${T0.getTime()}, ${T0.getTime()})`);

    await migrateDb(db);

    expect(await db.select().from(settings)).toEqual([
      {
        id: 'app',
        timezone: 'Europe/London',
        units: 'metric',
        weatherLocation: null,
        budgets: '{}',
        quietHoursEnabled: true,
        quietHoursStartMinute: 1380,
        quietHoursEndMinute: 360,
        updatedAt: T0,
      },
    ]);
    expect(await tableNames(db)).not.toContain('quiet_hours');
  });

  it('leaves quiet hours off when no window existed', async () => {
    const db = await migratedTo(POST_QUIET_HOURS_INDEX);
    const T0 = new Date('2025-12-01T00:00:00.000Z');

    await db.run(sql`INSERT INTO settings
      (id, timezone, units, weather_location, budgets, updated_at)
      VALUES ('app', 'UTC', 'metric', NULL, '{}', ${T0.getTime()})`);

    await migrateDb(db);

    const rows = await db.select().from(settings);
    expect(rows[0]).toMatchObject({
      quietHoursEnabled: false,
      quietHoursStartMinute: 22 * 60,
      quietHoursEndMinute: 7 * 60,
    });
    expect(await tableNames(db)).not.toContain('quiet_hours');
  });
});
