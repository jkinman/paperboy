import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/libsql/migrator';

import type { Db } from './client';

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

export async function migrateDb(
  db: Db,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  await migrate(db, { migrationsFolder });
}
