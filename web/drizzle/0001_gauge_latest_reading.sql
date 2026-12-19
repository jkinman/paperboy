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