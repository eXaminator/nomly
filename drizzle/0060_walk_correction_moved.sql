ALTER TABLE `supermarket_walk_correction_item` ADD `moved` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Corrections saved so far asserted the whole list; which articles were
-- actually moved is unknown, so they are dropped rather than replayed.
DELETE FROM `supermarket_walk_correction_item`;--> statement-breakpoint
DELETE FROM `supermarket_walk_correction`;
