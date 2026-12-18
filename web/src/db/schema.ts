/**
 * The database schema (web/SPEC.md → Schema, web/SPEC.md → Modules → Device
 * state machine). Drizzle over libSQL/SQLite, so the same schema runs against a
 * local SQLite file in dev and Turso in production.
 *
 * This ticket only needs devices and their hashed tokens; later tickets add
 * layouts, rotations, schedules, sources and readings.
 */

import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/** One physical paperboy unit. Device tokens are stored only as hashes. */
export const devices = sqliteTable(
  'devices',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    hwId: text('hw_id'),
    /** hex SHA-256 of the bearer token; the token itself is never stored. */
    tokenHash: text('token_hash').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    /** The last time the device polled; null until its first frame. */
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    uniqueIndex('devices_token_hash_unique').on(table.tokenHash),
    uniqueIndex('devices_hw_id_unique').on(table.hwId),
  ],
);

/** A device row as read from the database. */
export type DeviceRow = typeof devices.$inferSelect;
