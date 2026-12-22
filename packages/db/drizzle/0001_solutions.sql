ALTER TABLE `tasks` ADD `solution_md` text;--> statement-breakpoint
ALTER TABLE `user_progress` ADD `solution_revealed` integer DEFAULT false NOT NULL;