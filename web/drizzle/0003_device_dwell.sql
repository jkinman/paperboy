ALTER TABLE `devices` ADD `dwell_seconds` integer DEFAULT 300 NOT NULL;--> statement-breakpoint
UPDATE `devices` SET `dwell_seconds` = COALESCE((SELECT `device_layouts`.`dwell_seconds` FROM `device_layouts` WHERE `device_layouts`.`device_id` = `devices`.`id` ORDER BY `device_layouts`.`position` LIMIT 1), 300);--> statement-breakpoint
ALTER TABLE `device_layouts` DROP COLUMN `dwell_seconds`;