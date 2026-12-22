CREATE TABLE `command_log` (
	`id` integer PRIMARY KEY NOT NULL,
	`profile_id` integer NOT NULL,
	`room_id` integer,
	`session_id` text NOT NULL,
	`command` text NOT NULL,
	`program` text NOT NULL,
	`exit_code` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "command_log_command_ck" CHECK(length("command_log"."command") BETWEEN 1 AND 2000),
	CONSTRAINT "command_log_program_ck" CHECK(length("command_log"."program") BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE INDEX `command_log_profile_idx` ON `command_log` (`profile_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `command_log_program_idx` ON `command_log` (`profile_id`,`program`);--> statement-breakpoint
ALTER TABLE `rooms` ADD `cheatsheets_json` text DEFAULT '[]' NOT NULL;