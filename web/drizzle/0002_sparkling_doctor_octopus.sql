CREATE TABLE `frames` (
	`device_id` text PRIMARY KEY NOT NULL,
	`etag` text NOT NULL,
	`format` text NOT NULL,
	`refresh` text NOT NULL,
	`body` blob NOT NULL,
	`png` blob NOT NULL,
	`rendered_at` integer NOT NULL,
	`sent_at` integer NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
