ALTER TABLE `research` ADD `grape_sources` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `wines` ADD `sub_region` text;--> statement-breakpoint
ALTER TABLE `wines` ADD `vineyard` text;