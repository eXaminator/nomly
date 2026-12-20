CREATE TABLE `ingredient_purchase_source` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`purchase_id` integer NOT NULL,
	`kind` text NOT NULL,
	`meal_plan_id` integer,
	`recipe_id` integer,
	`recipe_title` text,
	`meal_date` text,
	`staple_group_id` integer,
	`staple_group_name` text,
	FOREIGN KEY (`purchase_id`) REFERENCES `ingredient_purchase`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`meal_plan_id`) REFERENCES `meal_plan`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipe`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`staple_group_id`) REFERENCES `staple_group`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `ingredient_purchase_source_purchase_idx` ON `ingredient_purchase_source` (`purchase_id`);--> statement-breakpoint
-- Backfill what is still known: purchases whose checked item has not been
-- swept yet get that item's current contributions (mirrors
-- recordPurchaseSources). Older purchases keep no rows — source unknown.
INSERT INTO `ingredient_purchase_source` (`purchase_id`, `kind`, `meal_plan_id`, `recipe_id`, `recipe_title`, `meal_date`)
SELECT p.`id`, 'meal', s.`meal_plan_id`, s.`recipe_id`, s.`recipe_title`, s.`meal_date`
FROM `ingredient_purchase` p
JOIN `shopping_item_source` s ON s.`item_id` = p.`shopping_item_id`;--> statement-breakpoint
INSERT INTO `ingredient_purchase_source` (`purchase_id`, `kind`, `staple_group_id`, `staple_group_name`)
SELECT p.`id`, 'staple', s.`staple_group_id`, s.`staple_group_name`
FROM `ingredient_purchase` p
JOIN `shopping_item_staple_source` s ON s.`item_id` = p.`shopping_item_id`;--> statement-breakpoint
INSERT INTO `ingredient_purchase_source` (`purchase_id`, `kind`)
SELECT p.`id`, 'manual'
FROM `ingredient_purchase` p
JOIN `shopping_item` i ON i.`id` = p.`shopping_item_id`
WHERE EXISTS (SELECT 1 FROM `shopping_item_amount` a WHERE a.`item_id` = i.`id`)
   OR (NOT EXISTS (SELECT 1 FROM `shopping_item_source` s WHERE s.`item_id` = i.`id`)
       AND NOT EXISTS (SELECT 1 FROM `shopping_item_staple_source` s WHERE s.`item_id` = i.`id`));
