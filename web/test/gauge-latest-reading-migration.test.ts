import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import { closeDb, createInMemoryDb, type Db } from '../src/db/client';
import { MIGRATIONS_FOLDER, migrateDb } from '../src/db/migrate';
import { gaugeReadings } from '../src/db/schema';

const HISTORY_INDEX = 14;

const openDbs: Db[] = [];
const tempFolders: string[] = [];

async function historyDb(): Promise<Db> {
  const folder = await mkdtemp(join(tmpdir(), 'paperboy-gauge-history-'));
  tempFolders.push(folder);
  const metaDir = join(folder, 'meta');
  await mkdir(metaDir, { recursive: true });

  const journal = JSON.parse(
    await readFile(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: Array<{ idx: number; tag: string }> };
  const entries = journal.entries.filter(
    (entry) => entry.idx <= HISTORY_INDEX,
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

describe('the latest-reading migration', () => {
  it('keeps each gauge’s newest reading and drops the rest', async () => {
    const db = await historyDb();

    await db.run(sql`INSERT INTO gauge_readings (gauge_id, at, reading) VALUES
      ('anthropic.week', 1000, 'older'),
      ('anthropic.week', 2000, 'newer'),
      ('openrouter.balance', 1500, 'only')`);

    await migrateDb(db);

    const rows = await db
      .select()
      .from(gaugeReadings)
      .orderBy(gaugeReadings.gaugeId);
    expect(rows).toEqual([
      { gaugeId: 'anthropic.week', at: new Date(2000), reading: 'newer' },
      { gaugeId: 'openrouter.balance', at: new Date(1500), reading: 'only' },
    ]);
  });
});
