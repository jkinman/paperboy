CREATE TABLE `gauge_readings` (
	`gauge_id` text NOT NULL,
	`at` integer NOT NULL,
	`reading` text NOT NULL,
	PRIMARY KEY(`gauge_id`, `at`)
);
