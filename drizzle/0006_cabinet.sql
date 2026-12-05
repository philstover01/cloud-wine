CREATE TABLE `bottle_places` (
	`bottle_id` integer PRIMARY KEY NOT NULL,
	`row_id` integer NOT NULL,
	`across` integer,
	`depth` integer,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`bottle_id`) REFERENCES `bottles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`row_id`) REFERENCES `cabinet_rows`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bottle_places_slot_check" CHECK(("bottle_places"."across" is null) = ("bottle_places"."depth" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bottle_places_slot_idx` ON `bottle_places` (`row_id`,`across`,`depth`);--> statement-breakpoint
CREATE TABLE `cabinet_rows` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`section_id` integer NOT NULL,
	`number` integer NOT NULL,
	`across` integer DEFAULT 1 NOT NULL,
	`depth` integer DEFAULT 1 NOT NULL,
	`bin_capacity` integer,
	FOREIGN KEY (`section_id`) REFERENCES `cabinet_sections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "cabinet_rows_number_check" CHECK("cabinet_rows"."number" >= 1),
	CONSTRAINT "cabinet_rows_across_check" CHECK("cabinet_rows"."across" between 1 and 12),
	CONSTRAINT "cabinet_rows_depth_check" CHECK("cabinet_rows"."depth" between 1 and 6),
	CONSTRAINT "cabinet_rows_bin_check" CHECK("cabinet_rows"."bin_capacity" is null or "cabinet_rows"."bin_capacity" between 1 and 200)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cabinet_rows_section_number_idx` ON `cabinet_rows` (`section_id`,`number`);--> statement-breakpoint
CREATE TABLE `cabinet_sections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`cabinet_id` integer NOT NULL,
	`name` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`cabinet_id`) REFERENCES `cabinets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `cabinet_sections_cabinet_id_idx` ON `cabinet_sections` (`cabinet_id`,`position`);--> statement-breakpoint
CREATE TABLE `cabinets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);
