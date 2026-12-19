DROP TABLE `rotation_layouts`;--> statement-breakpoint
DROP TABLE `rotations`;--> statement-breakpoint
DROP TABLE `schedules`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_devices` (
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
INSERT INTO `__new_devices`("id", "name", "hw_id", "token_hash", "created_at", "last_seen_at", "next_poll_seconds", "last_status_at", "last_status", "mode", "badge", "active_layout_id", "dwell_started_at", "force_full") SELECT "id", "name", "hw_id", "token_hash", "created_at", "last_seen_at", "next_poll_seconds", "last_status_at", "last_status", "mode", "badge", "active_layout_id", "dwell_started_at", "force_full" FROM `devices`;--> statement-breakpoint
DROP TABLE `devices`;--> statement-breakpoint
ALTER TABLE `__new_devices` RENAME TO `devices`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `devices_token_hash_unique` ON `devices` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `devices_hw_id_unique` ON `devices` (`hw_id`);