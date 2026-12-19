ALTER TABLE `settings` ADD `quiet_hours_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `quiet_hours_start_minute` integer DEFAULT 1320 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `quiet_hours_end_minute` integer DEFAULT 420 NOT NULL;--> statement-breakpoint
UPDATE `settings` SET `quiet_hours_enabled` = 1, `quiet_hours_start_minute` = (SELECT `start_minute` FROM `quiet_hours` ORDER BY `created_at`, `id` LIMIT 1), `quiet_hours_end_minute` = (SELECT `end_minute` FROM `quiet_hours` ORDER BY `created_at`, `id` LIMIT 1) WHERE EXISTS (SELECT 1 FROM `quiet_hours`);--> statement-breakpoint
DROP TABLE `quiet_hours`;
