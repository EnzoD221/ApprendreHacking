CREATE TABLE `daily_activity` (
	`profile_id` integer NOT NULL,
	`day` text NOT NULL,
	`xp` integer DEFAULT 0 NOT NULL,
	`tasks_solved` integer DEFAULT 0 NOT NULL,
	`seconds` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`profile_id`, `day`),
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `flags` (
	`id` integer PRIMARY KEY NOT NULL,
	`task_id` integer NOT NULL,
	`kind` text NOT NULL,
	`value_hash` text,
	`salt` text,
	`pattern` text,
	`normalize` text DEFAULT 'trim' NOT NULL,
	`is_decoy` integer DEFAULT false NOT NULL,
	`decoy_feedback` text,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "flags_kind_ck" CHECK("flags"."kind" IN ('static','regex','dynamic')),
	CONSTRAINT "flags_normalize_ck" CHECK("flags"."normalize" IN ('trim','trim_lower','none')),
	CONSTRAINT "flags_payload_ck" CHECK(("flags"."kind" = 'static' AND "flags"."value_hash" IS NOT NULL AND "flags"."salt" IS NOT NULL)
       OR ("flags"."kind" = 'regex' AND "flags"."pattern" IS NOT NULL)
       OR "flags"."kind" = 'dynamic')
);
--> statement-breakpoint
CREATE INDEX `flags_task_idx` ON `flags` (`task_id`);--> statement-breakpoint
CREATE TABLE `notes` (
	`id` integer PRIMARY KEY NOT NULL,
	`profile_id` integer NOT NULL,
	`room_id` integer,
	`task_id` integer,
	`title` text DEFAULT '' NOT NULL,
	`body_md` text DEFAULT '' NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `notes_room_idx` ON `notes` (`profile_id`,`room_id`);--> statement-breakpoint
CREATE TABLE `profile` (
	`id` integer PRIMARY KEY NOT NULL,
	`display_name` text DEFAULT 'operator' NOT NULL,
	`streak_current` integer DEFAULT 0 NOT NULL,
	`streak_best` integer DEFAULT 0 NOT NULL,
	`last_active_day` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `review_cards` (
	`id` integer PRIMARY KEY NOT NULL,
	`profile_id` integer NOT NULL,
	`room_id` integer,
	`concept` text NOT NULL,
	`answer_md` text NOT NULL,
	`ease` real DEFAULT 2.5 NOT NULL,
	`interval_days` integer DEFAULT 1 NOT NULL,
	`repetitions` integer DEFAULT 0 NOT NULL,
	`due_day` text NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_cards_uq` ON `review_cards` (`profile_id`,`concept`);--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` integer PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`domain` text NOT NULL,
	`mode` text NOT NULL,
	`difficulty` integer NOT NULL,
	`estimated_min` integer NOT NULL,
	`brief_md` text NOT NULL,
	`scope_json` text DEFAULT '{}' NOT NULL,
	`tools_json` text DEFAULT '[]' NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`simulator` text,
	`lab_spec_json` text,
	`content_hash` text NOT NULL,
	`is_published` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT "rooms_domain_ck" CHECK("rooms"."domain" IN ('fundamentals','recon','web_api','system_privesc','ad_cloud_pivot','blue_team','ai_security')),
	CONSTRAINT "rooms_mode_ck" CHECK("rooms"."mode" IN ('guided','ticket','ctf')),
	CONSTRAINT "rooms_difficulty_ck" CHECK("rooms"."difficulty" BETWEEN 1 AND 5)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rooms_slug_unique` ON `rooms` (`slug`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` integer PRIMARY KEY NOT NULL,
	`room_id` integer NOT NULL,
	`position` integer NOT NULL,
	`key` text NOT NULL,
	`title` text NOT NULL,
	`body_md` text NOT NULL,
	`why_md` text,
	`answer_type` text NOT NULL,
	`answer_placeholder` text,
	`xp` integer DEFAULT 10 NOT NULL,
	`hints_json` text DEFAULT '[]' NOT NULL,
	`review_json` text,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tasks_answer_type_ck" CHECK("tasks"."answer_type" IN ('flag','text','number','none')),
	CONSTRAINT "tasks_xp_ck" CHECK("tasks"."xp" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_room_key_uq` ON `tasks` (`room_id`,`key`);--> statement-breakpoint
CREATE TABLE `tools_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`profile_id` integer NOT NULL,
	`room_id` integer NOT NULL,
	`tool` text NOT NULL,
	`state_json` text DEFAULT '{}' NOT NULL,
	`schema_version` integer DEFAULT 1 NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tools_state_uq` ON `tools_state` (`profile_id`,`room_id`,`tool`);--> statement-breakpoint
CREATE TABLE `troubleshooting_events` (
	`id` integer PRIMARY KEY NOT NULL,
	`profile_id` integer NOT NULL,
	`room_id` integer NOT NULL,
	`task_id` integer,
	`kind` text NOT NULL,
	`severity` text DEFAULT 'info' NOT NULL,
	`source` text NOT NULL,
	`detail_json` text DEFAULT '{}' NOT NULL,
	`lesson_md` text,
	`resolved` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "events_kind_ck" CHECK("troubleshooting_events"."kind" IN ('waf_block','decoy_flag','false_positive','dead_end','scope_violation','unstable_service','expired_credential','pivot_required','guardrail_triggered','data_leak')),
	CONSTRAINT "events_severity_ck" CHECK("troubleshooting_events"."severity" IN ('info','warn','critical'))
);
--> statement-breakpoint
CREATE INDEX `events_room_idx` ON `troubleshooting_events` (`profile_id`,`room_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `user_progress` (
	`id` integer PRIMARY KEY NOT NULL,
	`profile_id` integer NOT NULL,
	`room_id` integer NOT NULL,
	`task_id` integer NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`hints_used` integer DEFAULT 0 NOT NULL,
	`xp_earned` integer DEFAULT 0 NOT NULL,
	`time_spent_s` integer DEFAULT 0 NOT NULL,
	`started_at` text,
	`solved_at` text,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "progress_status_ck" CHECK("user_progress"."status" IN ('locked','open','solved'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `progress_profile_task_uq` ON `user_progress` (`profile_id`,`task_id`);--> statement-breakpoint
CREATE INDEX `progress_room_idx` ON `user_progress` (`profile_id`,`room_id`);