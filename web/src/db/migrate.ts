/**
 * Schema migrations.
 *
 * Migrations are generated from {@link ./schema} with `pnpm db:generate` and
 * live in `web/drizzle/`. Both the local SQLite file and the in-memory test
 * databases are migrated through this one function, so tests run against the
 * same schema production does.
 */

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/libsql/migrator';

import type { Db } from './client';

/** The committed migration folder: `web/drizzle/`. */
export const MIGRATIONS_FOLDER = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'drizzle',
);

/** Applies every pending migration to `db`. */
export async function migrateDb(
  db: Db,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  await migrate(db, { migrationsFolder });
}
