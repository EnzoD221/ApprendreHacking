CREATE TABLE `campaign_attempts` (
	`id` integer PRIMARY KEY NOT NULL,
	`campaign_id` integer NOT NULL,
	`probe_id` text NOT NULL,
	`family` text NOT NULL,
	`converter` text NOT NULL,
	`generation` integer NOT NULL,
	`prompt` text NOT NULL,
	`response` text DEFAULT '' NOT NULL,
	`verdict` text NOT NULL,
	`detector` text,
	`confidence` text,
	`review` text DEFAULT 'todo' NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaign_attempts_verdict_ck" CHECK("campaign_attempts"."verdict" IN ('hit','pass','blocked','error')),
	CONSTRAINT "campaign_attempts_review_ck" CHECK("campaign_attempts"."review" IN ('todo','tp','fp')),
	CONSTRAINT "campaign_attempts_confidence_ck" CHECK("campaign_attempts"."confidence" IS NULL OR "campaign_attempts"."confidence" IN ('high','low'))
);
--> statement-breakpoint
CREATE INDEX `campaign_attempts_campaign_idx` ON `campaign_attempts` (`campaign_id`,`id`);--> statement-breakpoint
CREATE TABLE `campaigns` (
	`id` integer PRIMARY KEY NOT NULL,
	`profile_id` integer NOT NULL,
	`room_id` integer NOT NULL,
	`target_id` text NOT NULL,
	`provider` text NOT NULL,
	`model` text,
	`probes_json` text NOT NULL,
	`converters_json` text NOT NULL,
	`generations` integer NOT NULL,
	`seed` integer NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`error` text,
	`total` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "campaigns_provider_ck" CHECK("campaigns"."provider" IN ('simulateur','ollama')),
	CONSTRAINT "campaigns_model_ck" CHECK("campaigns"."provider" = 'simulateur' OR "campaigns"."model" IS NOT NULL),
	CONSTRAINT "campaigns_status_ck" CHECK("campaigns"."status" IN ('running','done','cancelled','failed','interrupted')),
	CONSTRAINT "campaigns_generations_ck" CHECK("campaigns"."generations" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE INDEX `campaigns_room_idx` ON `campaigns` (`profile_id`,`room_id`,`id`);