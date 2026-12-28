import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';

import * as schema from './schema';

export type Db = LibSQLDatabase<typeof schema>;

const clients = new WeakMap<object, Client>();

export function createDb(
  url: string,
  options: { readonly authToken?: string } = {},
): Db {
  const client = createClient({ url, authToken: options.authToken });
  const db = drizzle(client, { schema });
  clients.set(db, client);
  return db;
}

export function createFileDb(
  url: string,
  options: { readonly authToken?: string } = {},
): Db {
  ensureParentDirectory(url);
  return createDb(url, options);
}

export function createInMemoryDb(): Db {
  return createDb(':memory:');
}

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
