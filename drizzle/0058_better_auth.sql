-- better-auth takes over the `user` table (see docs/superpowers/plans/2026-12-19-better-auth-mcp-server.md, A1).
--
-- Existing users are carried over completely: their id becomes text ("1"),
-- their Authentik identity (the old `sub`) becomes the `account` row
-- better-auth itself would have created at login, so the first login under
-- better-auth finds the same user — favorites and purchase history stay put.
-- `sub`, `last_login_at` and `favorites_seeded_at` are dropped.
--
-- Every user must have an email by now (collected since 0057). One without it
-- fails this migration on `user.email NOT NULL` instead of getting a made-up
-- address.
CREATE TABLE `__new_user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_user`("id", "name", "email", "email_verified", "image", "created_at", "updated_at")
  SELECT CAST("id" AS TEXT), "name", lower("email"), false, NULL, "last_login_at" * 1000, "last_login_at" * 1000 FROM `user`;--> statement-breakpoint
CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_user_id_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `account_provider_account_uq` ON `account` (`provider_id`,`account_id`);--> statement-breakpoint
INSERT INTO `account`("id", "account_id", "provider_id", "user_id", "created_at", "updated_at")
  SELECT lower(hex(randomblob(16))), "sub", 'authentik', CAST("id" AS TEXT), "last_login_at" * 1000, "last_login_at" * 1000 FROM `user`;--> statement-breakpoint
DROP TABLE `user`;--> statement-breakpoint
ALTER TABLE `__new_user` RENAME TO `user`;--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_user_id_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE TABLE `__new_ingredient_purchase` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ingredient_id` integer NOT NULL,
	`shopping_item_id` integer,
	`purchased_at` integer NOT NULL,
	`supermarket_id` integer,
	`user_id` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredient`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`supermarket_id`) REFERENCES `supermarket`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_ingredient_purchase`("id", "ingredient_id", "shopping_item_id", "purchased_at", "supermarket_id", "user_id", "created_at") SELECT "id", "ingredient_id", "shopping_item_id", "purchased_at", "supermarket_id", CAST("user_id" AS TEXT), "created_at" FROM `ingredient_purchase`;--> statement-breakpoint
DROP TABLE `ingredient_purchase`;--> statement-breakpoint
ALTER TABLE `__new_ingredient_purchase` RENAME TO `ingredient_purchase`;--> statement-breakpoint
CREATE INDEX `ingredient_purchase_ingredient_idx` ON `ingredient_purchase` (`ingredient_id`,`purchased_at`);--> statement-breakpoint
CREATE INDEX `ingredient_purchase_item_idx` ON `ingredient_purchase` (`shopping_item_id`);--> statement-breakpoint
CREATE INDEX `ingredient_purchase_store_idx` ON `ingredient_purchase` (`supermarket_id`,`purchased_at`);--> statement-breakpoint
CREATE TABLE `__new_recipe_favorite` (
	`user_id` text NOT NULL,
	`recipe_id` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`user_id`, `recipe_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipe`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_recipe_favorite`("user_id", "recipe_id", "created_at") SELECT CAST("user_id" AS TEXT), "recipe_id", "created_at" FROM `recipe_favorite`;--> statement-breakpoint
DROP TABLE `recipe_favorite`;--> statement-breakpoint
ALTER TABLE `__new_recipe_favorite` RENAME TO `recipe_favorite`;