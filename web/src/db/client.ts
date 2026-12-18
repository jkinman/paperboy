/**
 * The database client: Drizzle over libSQL (web/SPEC.md → Stack).
 *
 * The same code opens a local SQLite file in development and a Turso database in
 * production; only the URL differs. Tests use {@link createInMemoryDb}, which
 * gives every test its own isolated `:memory:` database.
 */

import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';

import * as schema from './schema';

/** A Drizzle database typed with this app's schema. */
export type Db = LibSQLDatabase<typeof schema>;

/** The libSQL client behind each database, so it can be closed. */
const clients = new WeakMap<object, Client>();

/** Opens a database at a libSQL URL (`file:` locally, `libsql://` for Turso). */
export function createDb(
  url: string,
  options: { readonly authToken?: string } = {},
): Db {
  const client = createClient({ url, authToken: options.authToken });
  const db = drizzle(client, { schema });
  clients.set(db, client);
  return db;
}

/**
 * Opens the local SQLite file, creating its directory if needed, so
 * `pnpm dev` works from a clean checkout with no setup.
 */
export function createFileDb(
  url: string,
  options: { readonly authToken?: string } = {},
): Db {
  ensureParentDirectory(url);
  return createDb(url, options);
}

/** A fresh, isolated in-memory database, for tests. */
export function createInMemoryDb(): Db {
  return createDb(':memory:');
}

/** Closes a database opened by {@link createDb}. */
export async function closeDb(db: Db): Promise<void> {
  await clients.get(db)?.close();
}

function ensureParentDirectory(url: string): void {
  if (!url.startsWith('file:')) {
    return;
  }
  const path = url.slice('file:'.length);
  if (path === '' || path === ':memory:') {
    return;
  }
  mkdirSync(dirname(resolve(path)), { recursive: true });
}
