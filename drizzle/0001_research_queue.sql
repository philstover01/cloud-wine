CREATE TABLE `research_jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`wine_id` integer NOT NULL,
	`again` integer DEFAULT false NOT NULL,
	`created_by` text,
	`status` text DEFAULT 'waiting' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`not_before` text,
	`last_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`wine_id`) REFERENCES `wines`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "research_jobs_status_check" CHECK("research_jobs"."status" in ('waiting', 'running', 'done', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `research_jobs_status_idx` ON `research_jobs` (`status`,`id`);--> statement-breakpoint
CREATE INDEX `research_jobs_wine_id_idx` ON `research_jobs` (`wine_id`);--> statement-breakpoint
CREATE TABLE `research_queue_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`paused_reason` text,
	`paused_until` text,
	`updated_at` text NOT NULL,
	CONSTRAINT "research_queue_state_single_row" CHECK("research_queue_state"."id" = 1)
);
