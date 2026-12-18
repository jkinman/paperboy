CREATE TABLE `reporter_pushes` (
	`reporter_id` text NOT NULL,
	`source_id` text NOT NULL,
	`value` text NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`reporter_id`, `source_id`),
	FOREIGN KEY (`reporter_id`) REFERENCES `reporters`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `reporters` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_push_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reporters_token_hash_unique` ON `reporters` (`token_hash`);