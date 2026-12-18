CREATE TABLE `pairing_codes` (
	`code` text PRIMARY KEY NOT NULL,
	`hw_id` text NOT NULL,
	`fw` text NOT NULL,
	`panel` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`claimed_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pairing_codes_hw_id_unique` ON `pairing_codes` (`hw_id`);