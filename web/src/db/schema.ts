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
  blob,
  integer,
  primaryKey,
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

/**
 * The last frame the server sent each device (web/SPEC.md → Modules → Frame
 * service, → Schema → devices "last frame hash").
 *
 * One row per device, upserted whenever the frame's inputs change, so a poll
 * with the same inputs is answered from here: `etag` (the hash of the inputs)
 * decides `304`, `body` is the packed frame a later refresh diff reads, and
 * `png` is the dashboard thumbnail. Rendering only ever writes `renderedAt`,
 * so a test can tell a cached answer from a fresh render.
 */
export const frames = sqliteTable('frames', {
  /** The device this is the last frame for; one frame per device. */
  deviceId: text('device_id')
    .primaryKey()
    .references(() => devices.id, { onDelete: 'cascade' }),
  /** The frame's inputs hashed: served as the `ETag` (quoted), and the cache key. */
  etag: text('etag').notNull(),
  /** `gray2` or `bw1`, as sent in `X-Paperboy-Format`. */
  format: text('format').notNull(),
  /** `full`, `fast` or `partial`, as sent in `X-Paperboy-Refresh`. */
  refresh: text('refresh').notNull(),
  /** The decoded, packed frame body, for diffing and re-encoding on the next 200. */
  body: blob('body', { mode: 'buffer' }).notNull(),
  /** The quantised frame as a grayscale PNG, for the dashboard thumbnail. */
  png: blob('png', { mode: 'buffer' }).notNull(),
  /** When this frame was rendered; unchanged when a poll is answered from cache. */
  renderedAt: integer('rendered_at', { mode: 'timestamp_ms' }).notNull(),
  /** When this frame was last sent to the device. */
  sentAt: integer('sent_at', { mode: 'timestamp_ms' }).notNull(),
});

/** A cached frame row as read from the database. */
export type FrameRow = typeof frames.$inferSelect;

/**
 * One source's last result (web/SPEC.md → Modules → Source registry).
 *
 * A source keeps its **last good value** with the time it was fetched and its
 * **last error** with the time it happened, so a failing feed shows stale data
 * instead of a blank widget. `value` is the JSON-encoded fetched value (or the
 * last pushed value); a failure never overwrites it, and a success clears the
 * error.
 */
export const sourceStates = sqliteTable('source_states', {
  /** The source id from the registry (protocol/SPEC.md has none; sources are internal). */
  sourceId: text('source_id').primaryKey(),
  /** The last good value, JSON-encoded; null until the first success or push. */
  value: text('value'),
  /** When the last good value arrived. */
  fetchedAt: integer('fetched_at', { mode: 'timestamp_ms' }),
  /** The last error message; null after a success. */
  error: text('error'),
  /** When the last error was recorded. */
  errorAt: integer('error_at', { mode: 'timestamp_ms' }),
});

/** A source-state row as read from the database. */
export type SourceStateRow = typeof sourceStates.$inferSelect;

/**
 * One stored gauge reading (web/SPEC.md → Modules → Usage/gauge model).
 *
 * A provider's source emits **readings**; the model stores at most one per gauge
 * per five minutes (readings closer than that coalesce into the cluster's first
 * row) and prunes anything older than ninety days. `reading` is the JSON-encoded
 * `Reading` (its `at` matches the row's `at`), so the model's shapes can evolve
 * without a migration.
 */
export const gaugeReadings = sqliteTable(
  'gauge_readings',
  {
    /** The gauge the reading is for, e.g. `anthropic.week` (`provider.window`). */
    gaugeId: text('gauge_id').notNull(),
    /** When the reading was taken (the newest reading in its five-minute cluster). */
    at: integer('at', { mode: 'timestamp_ms' }).notNull(),
    /** The JSON-encoded reading value. */
    reading: text('reading').notNull(),
  },
  (table) => [primaryKey({ columns: [table.gaugeId, table.at] })],
);

/** A gauge-reading row as read from the database. */
export type GaugeReadingRow = typeof gaugeReadings.$inferSelect;

/**
 * The app's settings (web/SPEC.md → Dashboard screens → Settings): timezone,
 * units, weather location and weekly budgets, held as one row and read by
 * sources and widgets (through the frame's inputs).
 */
export const settings = sqliteTable('settings', {
  /** The single settings row; always `app`. */
  id: text('id').primaryKey(),
  /** An IANA timezone, e.g. `Europe/London`. */
  timezone: text('timezone').notNull(),
  /** `metric` or `imperial`. */
  units: text('units').notNull(),
  /** JSON `{ name, latitude, longitude }`, or null when unset. */
  weatherLocation: text('weather_location'),
  /** JSON `{ [providerId]: weeklyBudget }`; empty for none. */
  budgets: text('budgets').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

/** A settings row as read from the database. */
export type SettingsRow = typeof settings.$inferSelect;
