import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import { closeDb, createInMemoryDb, type Db } from '../src/db/client';
import { MIGRATIONS_FOLDER, migrateDb } from '../src/db/migrate';
import { deviceLayouts, devices, layouts } from '../src/db/schema';

const PRE_DWELL_MIGRATION_INDEX = 16;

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

async function columnNames(db: Db, table: string): Promise<string[]> {
  const rows = await db.all<{ name: string }>(
    sql`PRAGMA table_info(${sql.identifier(table)})`,
  );
  return rows.map((row) => row.name);
}

async function seedLayouts(db: Db): Promise<void> {
  const T0 = new Date('2025-12-01T00:00:00.000Z');
  await db.insert(layouts).values([
    { id: 'work', name: 'Work', widgets: [], createdAt: T0, updatedAt: T0 },
    { id: 'night', name: 'Night', widgets: [], createdAt: T0, updatedAt: T0 },
  ]);
}

async function seedDevice(db: Db, id: string): Promise<void> {
  const at = new Date('2025-12-01T00:00:00.000Z').getTime();
  await db.run(sql`INSERT INTO devices
    (id, name, hw_id, token_hash, created_at, dwell_started_at, badge)
    VALUES (${id}, ${id}, ${`hw-${id}`}, ${`hash-${id}`}, ${at}, ${at}, 1)`);
}

describe('one dwell per device migration', () => {
  it('moves the first layout override onto the device and drops the per-layout column', async () => {
    const db = await migratedTo(PRE_DWELL_MIGRATION_INDEX);
    await seedLayouts(db);
    await seedDevice(db, 'desk');
    await db.run(sql`INSERT INTO device_layouts
      (device_id, layout_id, position, dwell_seconds)
      VALUES ('desk', 'work', 0, 120), ('desk', 'night', 1, 600)`);

    await migrateDb(db);

    const rows = await db.select().from(devices);
    expect(rows[0]).toMatchObject({ id: 'desk', dwellSeconds: 120, mode: 'pinned' });
    expect(await db.select().from(deviceLayouts)).toEqual([
      { deviceId: 'desk', layoutId: 'work', position: 0 },
      { deviceId: 'desk', layoutId: 'night', position: 1 },
    ]);
    expect(await columnNames(db, 'device_layouts')).not.toContain('dwell_seconds');
    expect(await columnNames(db, 'devices')).toContain('dwell_seconds');
  });

  it('defaults to five minutes when the first layout has no override', async () => {
    const db = await migratedTo(PRE_DWELL_MIGRATION_INDEX);
    await seedLayouts(db);
    await seedDevice(db, 'desk');
    await db.run(sql`INSERT INTO device_layouts
      (device_id, layout_id, position, dwell_seconds)
      VALUES ('desk', 'work', 0, NULL), ('desk', 'night', 1, 600)`);

    await migrateDb(db);

    expect((await db.select().from(devices))[0]?.dwellSeconds).toBe(300);
  });

  it('defaults to five minutes when the device has no layouts', async () => {
    const db = await migratedTo(PRE_DWELL_MIGRATION_INDEX);
    await seedDevice(db, 'shelf');

    await migrateDb(db);

    expect((await db.select().from(devices))[0]?.dwellSeconds).toBe(300);
  });

  it('migrates a fresh database with the device dwell and no per-layout column', async () => {
    const db = createInMemoryDb();
    openDbs.push(db);

    await migrateDb(db);

    expect(await columnNames(db, 'devices')).toContain('dwell_seconds');
    expect(await columnNames(db, 'device_layouts')).not.toContain('dwell_seconds');
  });
});
