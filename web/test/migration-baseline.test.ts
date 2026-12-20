import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { getTableName, is, sql } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { afterEach, describe, expect, it } from 'vitest';

import { closeDb, createInMemoryDb, type Db } from '../src/db/client';
import { MIGRATIONS_FOLDER, migrateDb } from '../src/db/migrate';
import * as schema from '../src/db/schema';

const MAIN_BASELINE_WHEN = 1797769908615;

const openDbs: Db[] = [];

afterEach(async () => {
  while (openDbs.length > 0) {
    await closeDb(openDbs.pop()!);
  }
});

function openDb(): Db {
  const db = createInMemoryDb();
  openDbs.push(db);
  return db;
}

async function journalEntries(): Promise<Array<{ tag: string; when: number }>> {
  const journal = JSON.parse(
    await readFile(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: Array<{ tag: string; when: number }> };
  return journal.entries;
}

async function tableNames(db: Db): Promise<string[]> {
  const rows = await db.all<{ name: string }>(
    sql`SELECT name FROM sqlite_master
      WHERE type = 'table'
        AND name NOT LIKE 'sqlite_%'
        AND name <> '__drizzle_migrations'
      ORDER BY name`,
  );
  return rows.map((row) => row.name);
}

async function migrationRows(db: Db): Promise<Array<{ created_at: number }>> {
  return db.all<{ created_at: number }>(
    sql`SELECT created_at FROM __drizzle_migrations`,
  );
}

function tableNameOf(value: unknown): string | undefined {
  return is(value, SQLiteTable) ? getTableName(value) : undefined;
}

const schemaTableNames = Object.values(schema)
  .map(tableNameOf)
  .filter((name) => name !== undefined)
  .sort();

describe('the squashed baseline migration', () => {
  it('starts with a baseline stamped like the newest migration main shipped', async () => {
    const entries = await journalEntries();
    expect(entries[0]!.tag).toBe('0000_baseline');
    expect(entries[0]!.when).toBe(MAIN_BASELINE_WHEN);
    expect(entries.slice(1).every((entry) => entry.when > MAIN_BASELINE_WHEN)).toBe(true);
  });

  it('creates every schema table on a fresh database', async () => {
    const db = openDb();

    await migrateDb(db);

    expect(await tableNames(db)).toEqual(schemaTableNames);
  });

  it('applies only the newer migrations to a database main already migrated, keeping its data', async () => {
    const db = openDb();
    const entries = await journalEntries();
    const { tag } = entries[0]!;
    const baseline = await readFile(
      join(MIGRATIONS_FOLDER, `${tag}.sql`),
      'utf8',
    );
    for (const statement of baseline.split('--> statement-breakpoint')) {
      if (statement.trim() !== '') {
        await db.run(sql.raw(statement));
      }
    }
    await db.run(sql`CREATE TABLE __drizzle_migrations (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at numeric
    )`);
    await db.run(sql`INSERT INTO __drizzle_migrations (hash, created_at)
      VALUES ('legacy-chain', ${MAIN_BASELINE_WHEN})`);
    await db.run(sql`INSERT INTO layouts (id, name, widgets, created_at, updated_at)
      VALUES ('work', 'Work', '[]', 0, 0)`);

    await migrateDb(db);

    expect(await tableNames(db)).toEqual(schemaTableNames);
    expect(await db.select().from(schema.layouts)).toHaveLength(1);
    expect((await migrationRows(db)).map((row) => Number(row.created_at))).toEqual(
      entries.map((entry) => entry.when),
    );
  });
});
