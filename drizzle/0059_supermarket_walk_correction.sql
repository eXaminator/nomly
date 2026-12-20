CREATE TABLE `supermarket_walk_correction` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`supermarket_id` integer NOT NULL,
	`user_id` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`supermarket_id`) REFERENCES `supermarket`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `supermarket_walk_correction_store_idx` ON `supermarket_walk_correction` (`supermarket_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `supermarket_walk_correction_item` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`correction_id` integer NOT NULL,
	`ingredient_id` integer NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`correction_id`) REFERENCES `supermarket_walk_correction`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredient`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `supermarket_walk_correction_item_correction_idx` ON `supermarket_walk_correction_item` (`correction_id`,`position`);--> statement-breakpoint
CREATE INDEX `supermarket_walk_correction_item_ingredient_idx` ON `supermarket_walk_correction_item` (`ingredient_id`);