PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_gauge_readings` (
	`gauge_id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`reading` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_gauge_readings`("gauge_id", "at", "reading") SELECT "gauge_id", "at", "reading" FROM `gauge_readings` WHERE "at" = (SELECT MAX("latest"."at") FROM `gauge_readings` AS "latest" WHERE "latest"."gauge_id" = `gauge_readings`.`gauge_id`);--> statement-breakpoint
DROP TABLE `gauge_readings`;--> statement-breakpoint
ALTER TABLE `__new_gauge_readings` RENAME TO `gauge_readings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;
--> statement-breakpoint
ALTER TABLE `settings` ADD `quiet_hours_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `quiet_hours_start_minute` integer DEFAULT 1320 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `quiet_hours_end_minute` integer DEFAULT 420 NOT NULL;--> statement-breakpoint
UPDATE `settings` SET `quiet_hours_enabled` = 1, `quiet_hours_start_minute` = (SELECT `start_minute` FROM `quiet_hours` ORDER BY `created_at`, `id` LIMIT 1), `quiet_hours_end_minute` = (SELECT `end_minute` FROM `quiet_hours` ORDER BY `created_at`, `id` LIMIT 1) WHERE EXISTS (SELECT 1 FROM `quiet_hours`);--> statement-breakpoint
DROP TABLE `quiet_hours`;

--> statement-breakpoint
ALTER TABLE `devices` ADD `dwell_seconds` integer DEFAULT 300 NOT NULL;--> statement-breakpoint
UPDATE `devices` SET `dwell_seconds` = COALESCE((SELECT `device_layouts`.`dwell_seconds` FROM `device_layouts` WHERE `device_layouts`.`device_id` = `devices`.`id` ORDER BY `device_layouts`.`position` LIMIT 1), 300);--> statement-breakpoint
ALTER TABLE `device_layouts` DROP COLUMN `dwell_seconds`;
