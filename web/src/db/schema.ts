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

export type DeviceMode = 'cycling' | 'pinned';

export const devices = sqliteTable(
  'devices',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    hwId: text('hw_id'),
    tokenHash: text('token_hash').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }),
    nextPollSeconds: integer('next_poll_seconds').notNull().default(60),
    lastStatusAt: integer('last_status_at', { mode: 'timestamp_ms' }),
    lastStatus: text('last_status', { mode: 'json' }).$type<Status>(),
    mode: text('mode').$type<DeviceMode>().notNull().default('pinned'),
    badge: integer('badge', { mode: 'boolean' }).notNull().default(true),
    activeLayoutId: text('active_layout_id').references(() => layouts.id, {
      onDelete: 'set null',
    }),
    dwellStartedAt: integer('dwell_started_at', { mode: 'timestamp_ms' }),
    dwellSeconds: integer('dwell_seconds').notNull().default(300),
    forceFull: integer('force_full', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [
    uniqueIndex('devices_token_hash_unique').on(table.tokenHash),
    uniqueIndex('devices_hw_id_unique').on(table.hwId),
  ],
);

export type DeviceRow = typeof devices.$inferSelect;

export const pairingCodes = sqliteTable(
  'pairing_codes',
  {
    code: text('code').primaryKey(),
    hwId: text('hw_id').notNull(),
    fw: text('fw').notNull(),
    panel: text('panel').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    claimedAt: integer('claimed_at', { mode: 'timestamp_ms' }),
  },
  (table) => [uniqueIndex('pairing_codes_hw_id_unique').on(table.hwId)],
);

export type PairingCodeRow = typeof pairingCodes.$inferSelect;

export const frames = sqliteTable('frames', {
  deviceId: text('device_id')
    .primaryKey()
    .references(() => devices.id, { onDelete: 'cascade' }),
  etag: text('etag').notNull(),
  format: text('format').notNull(),
  refresh: text('refresh').notNull(),
  body: blob('body', { mode: 'buffer' }).notNull(),
  png: blob('png', { mode: 'buffer' }).notNull(),
  renderedAt: integer('rendered_at', { mode: 'timestamp_ms' }).notNull(),
  sentAt: integer('sent_at', { mode: 'timestamp_ms' }).notNull(),
  layoutId: text('layout_id'),
  lastFullAt: integer('last_full_at', { mode: 'timestamp_ms' }),
  window: text('window'),
  gray2: blob('gray2', { mode: 'buffer' }),
});

export type FrameRow = typeof frames.$inferSelect;

export const layouts = sqliteTable('layouts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  widgets: text('widgets', { mode: 'json' })
    .$type<StoredWidgetInstance[]>()
    .notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export type LayoutRow = typeof layouts.$inferSelect;

export const deviceLayouts = sqliteTable(
  'device_layouts',
  {
    deviceId: text('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    layoutId: text('layout_id')
      .notNull()
      .references(() => layouts.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.layoutId] }),
  ],
);

export type DeviceLayoutRow = typeof deviceLayouts.$inferSelect;

export const deviceViewLinks = sqliteTable(
  'device_view_links',
  {
    id: text('id').primaryKey(),
    deviceId: text('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    uniqueIndex('device_view_links_token_hash_unique').on(table.tokenHash),
  ],
);

export type DeviceViewLinkRow = typeof deviceViewLinks.$inferSelect;

export const sourceStates = sqliteTable('source_states', {
  sourceId: text('source_id').primaryKey(),
  value: text('value'),
  fetchedAt: integer('fetched_at', { mode: 'timestamp_ms' }),
  error: text('error'),
  errorAt: integer('error_at', { mode: 'timestamp_ms' }),
});

export type SourceStateRow = typeof sourceStates.$inferSelect;

export const gaugeReadings = sqliteTable('gauge_readings', {
  gaugeId: text('gauge_id').primaryKey(),
  at: integer('at', { mode: 'timestamp_ms' }).notNull(),
  reading: text('reading').notNull(),
});

export type GaugeReadingRow = typeof gaugeReadings.$inferSelect;

export const settings = sqliteTable('settings', {
  id: text('id').primaryKey(),
  timezone: text('timezone').notNull(),
  units: text('units').notNull(),
  weatherLocation: text('weather_location'),
  budgets: text('budgets').notNull(),
  quietHoursEnabled: integer('quiet_hours_enabled', { mode: 'boolean' })
    .notNull()
    .default(false),
  quietHoursStartMinute: integer('quiet_hours_start_minute')
    .notNull()
    .default(22 * 60),
  quietHoursEndMinute: integer('quiet_hours_end_minute').notNull().default(7 * 60),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export type SettingsRow = typeof settings.$inferSelect;

export const calendarLinks = sqliteTable('calendar_links', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull().unique(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
});
export type CalendarLinkRow = typeof calendarLinks.$inferSelect;

export type TodoLinkKind = 'sheet' | 'doc';

export const todoLinks = sqliteTable('todo_links', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull().unique(),
  kind: text('kind').$type<TodoLinkKind>().notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
});
export type TodoLinkRow = typeof todoLinks.$inferSelect;

export const reporters = sqliteTable(
  'reporters',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    lastPushAt: integer('last_push_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    uniqueIndex('reporters_token_hash_unique').on(table.tokenHash),
  ],
);

export type ReporterRow = typeof reporters.$inferSelect;

export const reporterPushes = sqliteTable(
  'reporter_pushes',
  {
    reporterId: text('reporter_id')
      .notNull()
      .references(() => reporters.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    value: text('value').notNull(),
    at: integer('at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.reporterId, table.sourceId] })],
);

export type ReporterPushRow = typeof reporterPushes.$inferSelect;
