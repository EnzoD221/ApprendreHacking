CREATE TABLE `proxy_history` (
	`id` integer PRIMARY KEY NOT NULL,
	`profile_id` integer NOT NULL,
	`room_id` integer NOT NULL,
	`source` text NOT NULL,
	`method` text NOT NULL,
	`host` text NOT NULL,
	`target` text NOT NULL,
	`request_raw` text NOT NULL,
	`status` integer NOT NULL,
	`status_text` text DEFAULT '' NOT NULL,
	`response_headers_json` text DEFAULT '[]' NOT NULL,
	`response_body` text DEFAULT '' NOT NULL,
	`length` integer DEFAULT 0 NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "proxy_history_source_ck" CHECK("proxy_history"."source" IN ('browser','repeater','intruder')),
	CONSTRAINT "proxy_history_request_ck" CHECK(length("proxy_history"."request_raw") BETWEEN 1 AND 20000),
	CONSTRAINT "proxy_history_status_ck" CHECK("proxy_history"."status" BETWEEN 0 AND 599)
);
--> statement-breakpoint
CREATE INDEX `proxy_history_room_idx` ON `proxy_history` (`profile_id`,`room_id`,`id`);--> statement-breakpoint
CREATE TABLE `report_findings` (
	`id` integer PRIMARY KEY NOT NULL,
	`report_id` integer NOT NULL,
	`position` integer NOT NULL,
	`title` text NOT NULL,
	`cvss_vector` text NOT NULL,
	`cvss_score` real NOT NULL,
	`severity` text NOT NULL,
	`cwe` text DEFAULT '' NOT NULL,
	`asset` text DEFAULT '' NOT NULL,
	`description_md` text DEFAULT '' NOT NULL,
	`steps_md` text DEFAULT '' NOT NULL,
	`impact_md` text DEFAULT '' NOT NULL,
	`remediation_md` text DEFAULT '' NOT NULL,
	`references_md` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "report_findings_score_ck" CHECK("report_findings"."cvss_score" BETWEEN 0 AND 10),
	CONSTRAINT "report_findings_severity_ck" CHECK("report_findings"."severity" IN ('None','Low','Medium','High','Critical')),
	CONSTRAINT "report_findings_status_ck" CHECK("report_findings"."status" IN ('open','fixed','accepted_risk')),
	CONSTRAINT "report_findings_vector_ck" CHECK("report_findings"."cvss_vector" LIKE 'CVSS:4.0/%')
);
--> statement-breakpoint
CREATE INDEX `report_findings_report_idx` ON `report_findings` (`report_id`,`position`);--> statement-breakpoint
CREATE TABLE `reports` (
	`id` integer PRIMARY KEY NOT NULL,
	`profile_id` integer NOT NULL,
	`room_id` integer,
	`title` text NOT NULL,
	`client` text DEFAULT '' NOT NULL,
	`author` text DEFAULT '' NOT NULL,
	`scope_md` text DEFAULT '' NOT NULL,
	`summary_md` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profile`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "reports_status_ck" CHECK("reports"."status" IN ('draft','final')),
	CONSTRAINT "reports_title_ck" CHECK(length("reports"."title") BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reports_room_uq` ON `reports` (`profile_id`,`room_id`) WHERE "reports"."room_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE `rooms` ADD `datasets_json` text DEFAULT '{}' NOT NULL;