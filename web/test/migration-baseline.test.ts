import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { getTableName, is, sql } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { afterEach, describe, expect, it } from 'vitest';

import { closeDb, createInMemoryDb, type Db } from '../src/db/client';
import { MIGRATIONS_FOLDER, migrateDb } from '../src/db/migrate';
import * as schema from '../src/db/schema';

const NEWEST_OLD_WHEN = 1797652056767;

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

async function journalEntry(): Promise<{ tag: string; when: number }> {
  const journal = JSON.parse(
    await readFile(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: Array<{ tag: string; when: number }> };
  expect(journal.entries).toHaveLength(1);
  return journal.entries[0]!;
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
  it('carries the newest old migration timestamp', async () => {
    expect((await journalEntry()).when).toBe(NEWEST_OLD_WHEN);
  });

  it('creates every schema table on a fresh database', async () => {
    const db = openDb();

    await migrateDb(db);

    expect(await tableNames(db)).toEqual(schemaTableNames);
  });

  it('skips a database already migrated by the old chain and keeps its data', async () => {
    const db = openDb();
    const { tag } = await journalEntry();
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
      VALUES ('legacy-chain', ${NEWEST_OLD_WHEN})`);
    await db.run(sql`INSERT INTO layouts (id, name, widgets, created_at, updated_at)
      VALUES ('work', 'Work', '[]', 0, 0)`);

    await migrateDb(db);

    expect(await tableNames(db)).toEqual(schemaTableNames);
    expect(await db.select().from(schema.layouts)).toHaveLength(1);
    expect(await migrationRows(db)).toEqual([{ created_at: NEWEST_OLD_WHEN }]);
  });
});
