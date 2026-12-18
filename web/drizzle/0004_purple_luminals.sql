CREATE TABLE `settings` (
	`id` text PRIMARY KEY NOT NULL,
	`timezone` text NOT NULL,
	`units` text NOT NULL,
	`weather_location` text,
	`budgets` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `source_states` (
	`source_id` text PRIMARY KEY NOT NULL,
	`value` text,
	`fetched_at` integer,
	`error` text,
	`error_at` integer
);
