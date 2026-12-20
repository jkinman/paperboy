CREATE TABLE IF NOT EXISTS `calendar_links` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `calendar_links_url_unique` ON `calendar_links` (`url`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `device_layouts` (
	`device_id` text NOT NULL,
	`layout_id` text NOT NULL,
	`position` integer NOT NULL,
	`dwell_seconds` integer,
	PRIMARY KEY(`device_id`, `layout_id`),
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`layout_id`) REFERENCES `layouts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `device_view_links` (
	`id` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `device_view_links_token_hash_unique` ON `device_view_links` (`token_hash`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`hw_id` text,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer,
	`next_poll_seconds` integer DEFAULT 60 NOT NULL,
	`last_status_at` integer,
	`last_status` text,
	`mode` text DEFAULT 'pinned' NOT NULL,
	`badge` integer DEFAULT true NOT NULL,
	`active_layout_id` text,
	`dwell_started_at` integer,
	`force_full` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`active_layout_id`) REFERENCES `layouts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `devices_token_hash_unique` ON `devices` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `devices_hw_id_unique` ON `devices` (`hw_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `frames` (
	`device_id` text PRIMARY KEY NOT NULL,
	`etag` text NOT NULL,
	`format` text NOT NULL,
	`refresh` text NOT NULL,
	`body` blob NOT NULL,
	`png` blob NOT NULL,
	`rendered_at` integer NOT NULL,
	`sent_at` integer NOT NULL,
	`layout_id` text,
	`last_full_at` integer,
	`window` text,
	`gray2` blob,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `gauge_readings` (
	`gauge_id` text NOT NULL,
	`at` integer NOT NULL,
	`reading` text NOT NULL,
	PRIMARY KEY(`gauge_id`, `at`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `layouts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`widgets` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `pairing_codes` (
	`code` text PRIMARY KEY NOT NULL,
	`hw_id` text NOT NULL,
	`fw` text NOT NULL,
	`panel` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`claimed_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `pairing_codes_hw_id_unique` ON `pairing_codes` (`hw_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `quiet_hours` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`layout_id` text NOT NULL,
	`days` integer NOT NULL,
	`start_minute` integer NOT NULL,
	`end_minute` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`layout_id`) REFERENCES `layouts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reporter_pushes` (
	`reporter_id` text NOT NULL,
	`source_id` text NOT NULL,
	`value` text NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`reporter_id`, `source_id`),
	FOREIGN KEY (`reporter_id`) REFERENCES `reporters`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reporters` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_push_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reporters_token_hash_unique` ON `reporters` (`token_hash`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `settings` (
	`id` text PRIMARY KEY NOT NULL,
	`timezone` text NOT NULL,
	`units` text NOT NULL,
	`weather_location` text,
	`budgets` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `source_states` (
	`source_id` text PRIMARY KEY NOT NULL,
	`value` text,
	`fetched_at` integer,
	`error` text,
	`error_at` integer
);
