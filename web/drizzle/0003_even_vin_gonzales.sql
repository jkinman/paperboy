ALTER TABLE `devices` ADD `next_poll_seconds` integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE `devices` ADD `last_status_at` integer;--> statement-breakpoint
ALTER TABLE `devices` ADD `last_status` text;