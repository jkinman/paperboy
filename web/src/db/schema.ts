/**
 * The database schema (web/SPEC.md → Schema, web/SPEC.md → Modules → Device
 * state machine). Drizzle over libSQL/SQLite, so the same schema runs against a
 * local SQLite file in dev and Turso in production.
 *
 * This ticket needs devices, their hashed tokens and the pending pairing codes
 * the owner claims; later tickets add layouts, rotations, schedules, sources and
 * readings.
 */

import type { Status } from 'protocol';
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
    /**
     * Seconds the server last told this device to wait before its next poll
     * (`X-Paperboy-Next`). Offline marking counts three of *this* interval, so
     * a quiet-hours-length sleep never reads as a dead unit.
     */
    nextPollSeconds: integer('next_poll_seconds').notNull().default(60),
    /** When the last status report arrived; null until the first report. */
    lastStatusAt: integer('last_status_at', { mode: 'timestamp_ms' }),
    /** The last `POST /status` body this device sent (protocol/SPEC.md). */
    lastStatus: text('last_status', { mode: 'json' }).$type<Status>(),
  },
  (table) => [
    uniqueIndex('devices_token_hash_unique').on(table.tokenHash),
    uniqueIndex('devices_hw_id_unique').on(table.hwId),
  ],
);

/** A device row as read from the database. */
export type DeviceRow = typeof devices.$inferSelect;

/**
 * A pending pairing request (protocol/SPEC.md → Lifecycle → Pair).
 *
 * A device that has not paired yet posts its `hwId` and gets one of these: the
 * six-character code it shows on the panel. The row is what makes the re-post
 * idempotent (one code per `hwId` until it expires) and what the owner's claim
 * writes `claimedAt` to. The device's token is minted, and the device row
 * created, when the device collects the claimed code — so no plaintext token is
 * ever stored.
 */
export const pairingCodes = sqliteTable(
  'pairing_codes',
  {
    /** The six-character code the device shows for the owner to type in. */
    code: text('code').primaryKey(),
    /** The hardware id that asked for this code; one open pairing per unit. */
    hwId: text('hw_id').notNull(),
    fw: text('fw').notNull(),
    panel: text('panel').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    /** When the owner claimed the code; null while the device is still waiting. */
    claimedAt: integer('claimed_at', { mode: 'timestamp_ms' }),
  },
  (table) => [uniqueIndex('pairing_codes_hw_id_unique').on(table.hwId)],
);

/** A pairing code row as read from the database. */
export type PairingCodeRow = typeof pairingCodes.$inferSelect;
