/**
 * Schema migrations.
 *
 * Migrations are generated from {@link ./schema} with `pnpm db:generate` and
 * live in `web/drizzle/`. Both the local SQLite file and the in-memory test
 * databases are migrated through this one function, so tests run against the
 * same schema production does.
 */

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/libsql/migrator';

import type { Db } from './client';

/**
 * The committed migration folder: `web/drizzle/`.
 *
 * In source (dev, tests) it sits two levels above this file. In a bundled
 * serverless function (Vercel) this module is a chunk under `.next/server/`,
 * and the folder is traced in via `outputFileTracingIncludes` near the app
 * root. Walk up from the module and the working directory for the folder
 * that actually holds Drizzle's journal.
 */
export const MIGRATIONS_FOLDER = findMigrationsFolder();

function findMigrationsFolder(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates: string[] = [
    join(process.cwd(), 'drizzle'),
    join(process.cwd(), 'web', 'drizzle'),
  ];
  for (let dir = here, depth = 0; depth < 6; depth += 1, dir = dirname(dir)) {
    candidates.push(join(dir, 'drizzle'));
  }
  const found = candidates.find((candidate) =>
    existsSync(join(candidate, 'meta', '_journal.json')),
  );
  if (found === undefined) {
    throw new Error(
      `Cannot find Drizzle migrations; looked in: ${candidates.join(', ')}`,
    );
  }
  return found;
}

/** Applies every pending migration to `db`. */
export async function migrateDb(
  db: Db,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  await migrate(db, { migrationsFolder });
}
