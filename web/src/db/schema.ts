/**
 * The database schema (web/SPEC.md → Schema, web/SPEC.md → Modules → Device
 * state machine). Drizzle over libSQL/SQLite, so the same schema runs against a
 * local SQLite file in dev and Turso in production.
 *
 * This ticket needs devices, their hashed tokens and the pending pairing codes
 * the owner claims; #16 adds the layouts a device shows and its position; #114
 * gives each device its own ordered layout list (`device_layouts`), while the
 * legacy rotations and schedules remain until #116 removes them. Later tickets
 * add sources and readings.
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

import type { StoredWidgetInstance } from '../layouts/types';

/** How a device moves through its own layouts (web/SPEC.md → Cycling / pinned). */
export type DeviceMode = 'cycling' | 'pinned';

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
    /** Cycling follows the device's layouts on a timer; pinned stays put. */
    mode: text('mode').$type<DeviceMode>().notNull().default('pinned'),
    /**
     * Whether the compositor draws the cycling/pinned badge on this device's
     * frames (#17). On by default; the owner turns it off for a clean display.
     */
    badge: integer('badge', { mode: 'boolean' }).notNull().default(true),
    /**
     * Legacy rotation pointer, kept until the Rotations screen and tables are
     * removed (#116). It was the migration source for the device's own layouts;
     * playback no longer reads it.
     */
    rotationId: text('rotation_id').references(() => rotations.id, {
      onDelete: 'set null',
    }),
    /** The layout the device is anchored on; null means the first of its layouts. */
    activeLayoutId: text('active_layout_id').references(() => layouts.id, {
      onDelete: 'set null',
    }),
    /** When the current layout's dwell started, for the cycling timer. */
    dwellStartedAt: integer('dwell_started_at', { mode: 'timestamp_ms' }),
    /**
     * Set by the dashboard's "force full refresh" (#14): the device's next poll
     * is answered with a full `gray2` frame even if nothing changed, then this
     * is cleared. The refresh planner (#11) reads it as its `force-full` reason.
     */
    forceFull: integer('force_full', { mode: 'boolean' }).notNull().default(false),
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
  /**
   * The layout this frame was rendered from (#11). The refresh planner sends a
   * `full` refresh when it changes. Null for rows written before the planner.
   */
  layoutId: text('layout_id'),
  /**
   * When the device last got a `full` refresh (#11). The planner forces one
   * once 30 minutes have passed since. Null before the planner knew.
   */
  lastFullAt: integer('last_full_at', { mode: 'timestamp_ms' }),
  /**
   * The `X-Paperboy-Window` of a `partial` frame as `x,y,w,h`; null otherwise.
   */
  window: text('window'),
  /**
   * The last rendered 4-gray body (packed, 96,000 bytes) (#11). The planner
   * diffs the next render against it, whatever the frame actually sent.
   */
  gray2: blob('gray2', { mode: 'buffer' }),
});

/** A cached frame row as read from the database. */
export type FrameRow = typeof frames.$inferSelect;

/**
 * A layout: an arrangement of widgets that fills the panel (web/SPEC.md →
 * Layout). The widget instances are JSON — a rendered layout's widget
 * *functions* can't be stored — and the store resolves them back through the
 * widget registry.
 */
export const layouts = sqliteTable('layouts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** The ordered widget instances; see {@link StoredWidgetInstance}. */
  widgets: text('widgets', { mode: 'json' })
    .$type<StoredWidgetInstance[]>()
    .notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

/** A layout row as read from the database. */
export type LayoutRow = typeof layouts.$inferSelect;

/**
 * One layout's place in a device's own ordered layout list (#114), with its
 * dwell. `dwellSeconds` null means the five-minute default. Order is the
 * `position`; each device owns its own list and can show the same layout once.
 */
export const deviceLayouts = sqliteTable(
  'device_layouts',
  {
    deviceId: text('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    layoutId: text('layout_id')
      .notNull()
      .references(() => layouts.id, { onDelete: 'cascade' }),
    /** 0-based order within the device's layouts. */
    position: integer('position').notNull(),
    /** The layout's dwell override in seconds; null uses the default. */
    dwellSeconds: integer('dwell_seconds'),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.layoutId] }),
  ],
);

/** A device-layout row as read from the database. */
export type DeviceLayoutRow = typeof deviceLayouts.$inferSelect;

/** A rotation: an ordered list of layouts (web/SPEC.md → Rotation). */
export const rotations = sqliteTable('rotations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

/** A rotation row as read from the database. */
export type RotationRow = typeof rotations.$inferSelect;

/**
 * One layout's place in a rotation, with its dwell (web/SPEC.md → Rotation).
 *
 * A layout can appear in several rotations and a rotation can order the same
 * layouts differently, so the pairing is its own row. `dwellSeconds` null means
 * the rotation-wide default (five minutes).
 */
export const rotationLayouts = sqliteTable(
  'rotation_layouts',
  {
    rotationId: text('rotation_id')
      .notNull()
      .references(() => rotations.id, { onDelete: 'cascade' }),
    layoutId: text('layout_id')
      .notNull()
      .references(() => layouts.id, { onDelete: 'cascade' }),
    /** 0-based order within the rotation. */
    position: integer('position').notNull(),
    /** The layout's dwell override in seconds; null uses the default. */
    dwellSeconds: integer('dwell_seconds'),
  },
  (table) => [
    primaryKey({ columns: [table.rotationId, table.layoutId] }),
  ],
);

/** A rotation-layout row as read from the database. */
export type RotationLayoutRow = typeof rotationLayouts.$inferSelect;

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

/**
 * A schedule: a rotation that is active during a weekly window (web/SPEC.md →
 * Schedule). "Weekdays 08–18 → Work" is one row.
 *
 * `days` is a bitmask with bit 0 = Monday … bit 6 = Sunday, and it names the
 * day each window *starts* on: a window that crosses midnight (e.g. 22:00–07:00)
 * also covers the small hours of the following day. Times are minutes from local
 * midnight in the configured timezone, `startMinute` inclusive and `endMinute`
 * exclusive.
 */
export const schedules = sqliteTable('schedules', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** The rotation this rule selects; a schedule with no layouts shows hello. */
  rotationId: text('rotation_id')
    .notNull()
    .references(() => rotations.id, { onDelete: 'cascade' }),
  /** Bit 0 = Monday … bit 6 = Sunday; the days the window starts on. */
  days: integer('days').notNull(),
  /** Minutes from local midnight when the window opens (inclusive). */
  startMinute: integer('start_minute').notNull(),
  /** Minutes from local midnight when it closes (exclusive). */
  endMinute: integer('end_minute').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

/** A schedule row as read from the database. */
export type ScheduleRow = typeof schedules.$inferSelect;

/**
 * Quiet hours: a night layout shown during a weekly window (web/SPEC.md →
 * Quiet hours). The window has the same shape as a {@link schedules} one; its
 * `layoutId` is the single layout the panel rests on.
 */
export const quietHours = sqliteTable('quiet_hours', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** The night layout drawn while this window is open. */
  layoutId: text('layout_id')
    .notNull()
    .references(() => layouts.id, { onDelete: 'cascade' }),
  /** Bit 0 = Monday … bit 6 = Sunday; the days the window starts on. */
  days: integer('days').notNull(),
  /** Minutes from local midnight when quiet hours open (inclusive). */
  startMinute: integer('start_minute').notNull(),
  /** Minutes from local midnight when they close (exclusive). */
  endMinute: integer('end_minute').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

/** A quiet-hours row as read from the database. */
export type QuietHoursRow = typeof quietHours.$inferSelect;

/**
 * A reporter token, one per machine (web/SPEC.md → Modules → Ingest service, →
 * Dashboard screens → Reporters).
 *
 * The owner creates one per computer in the dashboard; the reporter on that
 * machine pushes with it. Like device tokens it is stored only as a hash, so a
 * database leak can't be replayed, and revoking it is deleting the row.
 * `lastPushAt` is what the Reporters screen shows as "last push per machine".
 */
export const reporters = sqliteTable(
  'reporters',
  {
    id: text('id').primaryKey(),
    /** The owner's label for the machine, e.g. `Work laptop`. */
    name: text('name').notNull(),
    /** hex SHA-256 of the reporter token; the token itself is never stored. */
    tokenHash: text('token_hash').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    /** When this machine last pushed; null until it does. */
    lastPushAt: integer('last_push_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    uniqueIndex('reporters_token_hash_unique').on(table.tokenHash),
  ],
);

/** A reporter row as read from the database. */
export type ReporterRow = typeof reporters.$inferSelect;

/**
 * One machine's most recent push for one source (web/SPEC.md → Modules →
 * Ingest service: "stores per-machine values and sums them per source").
 *
 * A push replaces this machine's value for that source and leaves every other
 * machine's alone, so several machines add up rather than overwrite each other.
 * The value is the JSON body the reporter sent, unmodified; the source's own
 * combiner turns the set of them into the stored source value and its gauges.
 * Rows go with their reporter when it is revoked.
 */
export const reporterPushes = sqliteTable(
  'reporter_pushes',
  {
    reporterId: text('reporter_id')
      .notNull()
      .references(() => reporters.id, { onDelete: 'cascade' }),
    /** The push-fed source id, e.g. `claude-code`. */
    sourceId: text('source_id').notNull(),
    /** The machine's last pushed body, JSON-encoded. */
    value: text('value').notNull(),
    /** When this machine last pushed this source. */
    at: integer('at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.reporterId, table.sourceId] })],
);

/** A reporter-push row as read from the database. */
export type ReporterPushRow = typeof reporterPushes.$inferSelect;
