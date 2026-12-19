CREATE TABLE `device_layouts` (
	`device_id` text NOT NULL,
	`layout_id` text NOT NULL,
	`position` integer NOT NULL,
	`dwell_seconds` integer,
	PRIMARY KEY(`device_id`, `layout_id`),
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`layout_id`) REFERENCES `layouts`(`id`) ON UPDATE no action ON DELETE cascade
);
