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

import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/libsql/migrator';

import { backfillDeviceLayouts } from './backfill-device-layouts';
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

/** Options for {@link migrateDb}. */
export interface MigrateOptions {
  /** The instant used when a data migration evaluates schedules. */
  readonly now?: Date;
}

/**
 * Applies every pending migration to `db`, then runs the one-time device-layout
 * backfill when this call introduced the `device_layouts` table. Checking the
 * table's absence before and presence after is what makes the backfill run once
 * for existing databases and never for devices added later.
 */
export async function migrateDb(
  db: Db,
  migrationsFolder: string = MIGRATIONS_FOLDER,
  options: MigrateOptions = {},
): Promise<void> {
  const hadDeviceLayouts = await tableExists(db, 'device_layouts');
  await migrate(db, { migrationsFolder });
  if (!hadDeviceLayouts && (await tableExists(db, 'device_layouts'))) {
    await backfillDeviceLayouts(db, options.now ?? new Date());
  }
}

async function tableExists(db: Db, name: string): Promise<boolean> {
  const rows = await db.all<{ name: string }>(
    sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ${name}`,
  );
  return rows.length > 0;
}
