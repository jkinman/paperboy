CREATE TABLE `layouts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`widgets` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rotation_layouts` (
	`rotation_id` text NOT NULL,
	`layout_id` text NOT NULL,
	`position` integer NOT NULL,
	`dwell_seconds` integer,
	PRIMARY KEY(`rotation_id`, `layout_id`),
	FOREIGN KEY (`rotation_id`) REFERENCES `rotations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`layout_id`) REFERENCES `layouts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `rotations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `devices` ADD `mode` text DEFAULT 'pinned' NOT NULL;--> statement-breakpoint
ALTER TABLE `devices` ADD `rotation_id` text REFERENCES rotations(id);--> statement-breakpoint
ALTER TABLE `devices` ADD `active_layout_id` text REFERENCES layouts(id);--> statement-breakpoint
ALTER TABLE `devices` ADD `dwell_started_at` integer;