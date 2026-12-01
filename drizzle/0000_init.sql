CREATE TABLE `bottles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`wine_id` integer NOT NULL,
	`status` text DEFAULT 'in_cellar' NOT NULL,
	`added_at` text NOT NULL,
	`consumed_at` text,
	`rating` integer,
	`note` text,
	FOREIGN KEY (`wine_id`) REFERENCES `wines`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bottles_status_check" CHECK("bottles"."status" in ('in_cellar', 'consumed')),
	CONSTRAINT "bottles_rating_check" CHECK("bottles"."rating" is null or "bottles"."rating" between 1 and 5)
);
--> statement-breakpoint
CREATE INDEX `bottles_wine_id_idx` ON `bottles` (`wine_id`);--> statement-breakpoint
CREATE INDEX `bottles_status_idx` ON `bottles` (`status`);--> statement-breakpoint
CREATE TABLE `event_bottles` (
	`event_id` integer NOT NULL,
	`bottle_id` integer NOT NULL,
	PRIMARY KEY(`event_id`, `bottle_id`),
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bottle_id`) REFERENCES `bottles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `event_bottles_bottle_id_idx` ON `event_bottles` (`bottle_id`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`date` text NOT NULL,
	`note` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `photos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`bottle_id` integer NOT NULL,
	`path` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`bottle_id`) REFERENCES `bottles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `photos_bottle_id_idx` ON `photos` (`bottle_id`);--> statement-breakpoint
CREATE TABLE `research` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`wine_id` integer NOT NULL,
	`ready_from` integer,
	`peak` integer,
	`drink_by` integer,
	`rung` integer NOT NULL,
	`confidence` text NOT NULL,
	`reason` text NOT NULL,
	`sources` text DEFAULT '[]' NOT NULL,
	`overridden` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text,
	FOREIGN KEY (`wine_id`) REFERENCES `wines`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "research_rung_check" CHECK("research"."rung" between 1 and 4),
	CONSTRAINT "research_confidence_check" CHECK("research"."confidence" in ('high', 'medium', 'low'))
);
--> statement-breakpoint
CREATE INDEX `research_wine_id_idx` ON `research` (`wine_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `wines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`producer` text NOT NULL,
	`name` text NOT NULL,
	`vintage` integer,
	`appellation` text,
	`region` text,
	`country` text,
	`grapes` text DEFAULT '[]' NOT NULL,
	`colour` text,
	`style` text,
	`lat` real,
	`lng` real,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "wines_colour_check" CHECK("wines"."colour" is null or "wines"."colour" in ('red', 'white', 'rose', 'orange'))
);
