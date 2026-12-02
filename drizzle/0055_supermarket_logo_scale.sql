ALTER TABLE `supermarket` ADD `logo_scale` integer;--> statement-breakpoint
-- Carry over the logo padding (px around the logo in a 42px-high pill) as the
-- share of the pill's height the logo covered: 0 px → 100 %, 6 px → 71 %.
UPDATE `supermarket` SET `logo_scale` = MAX(30, CAST(ROUND((42 - 2 * `logo_padding`) * 100.0 / 42) AS integer)) WHERE `logo_padding` IS NOT NULL;
