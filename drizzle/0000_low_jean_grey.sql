CREATE TABLE `audit` (
	`id` text PRIMARY KEY NOT NULL,
	`space` text NOT NULL,
	`actor` text NOT NULL,
	`event` text NOT NULL,
	`details` text NOT NULL,
	`time` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`space` text NOT NULL,
	`member` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`points` integer NOT NULL,
	`time` text NOT NULL,
	`actor` text NOT NULL,
	`day` text,
	`reason` text,
	`policy_version` integer NOT NULL,
	`request_key` text NOT NULL,
	FOREIGN KEY (`member`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ledger_request_key_unique` ON `ledger` (`request_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_visit_per_day` ON `ledger` (`member`,`day`);--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`space` text NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`tier` text DEFAULT 'Regular' NOT NULL,
	`status` text DEFAULT 'Active' NOT NULL,
	`card` text,
	`points` integer DEFAULT 0 NOT NULL,
	`last` text DEFAULT '' NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unique_card` ON `members` (`card`);--> statement-breakpoint
CREATE TABLE `policies` (
	`space` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`zone` text NOT NULL,
	`start` integer NOT NULL,
	`end` integer NOT NULL,
	`confirmed` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `requests` (
	`id` text PRIMARY KEY NOT NULL,
	`actor` text NOT NULL,
	`hash` text NOT NULL,
	`time` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `staff` (
	`email` text PRIMARY KEY NOT NULL,
	`role` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER ledger_guard BEFORE INSERT ON ledger BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM members WHERE id=NEW.member AND space=NEW.space AND status='Active') THEN RAISE(ABORT,'inactive_account') END;
 SELECT CASE WHEN (SELECT points FROM members WHERE id=NEW.member)+NEW.points<0 THEN RAISE(ABORT,'insufficient_balance') END;
 SELECT CASE WHEN NEW.policy_version<>COALESCE((SELECT version FROM policies WHERE space=NEW.space),1) THEN RAISE(ABORT,'policy_changed') END;
 SELECT CASE WHEN NEW.type='Visit reward' AND (NEW.space<>'sandbox' OR NEW.day IS NULL OR NEW.points<> CASE (SELECT tier FROM members WHERE id=NEW.member) WHEN 'VIP' THEN 20 ELSE 10 END OR (SELECT card FROM members WHERE id=NEW.member) IS NULL) THEN RAISE(ABORT,'invalid_visit') END;
 SELECT CASE WHEN NEW.type='Cash payout' AND (NEW.points>-100 OR NEW.points%10<>0) THEN RAISE(ABORT,'invalid_payout') END;
END;
--> statement-breakpoint
CREATE TRIGGER ledger_balance AFTER INSERT ON ledger BEGIN
 UPDATE members SET points=points+NEW.points,last= CASE WHEN NEW.type='Visit reward' THEN NEW.day ELSE last END WHERE id=NEW.member;
END;
--> statement-breakpoint
CREATE TRIGGER ledger_no_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT,'append_only_history'); END;
--> statement-breakpoint
CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT,'append_only_history'); END;
--> statement-breakpoint
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'append_only_history'); END;
--> statement-breakpoint
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'append_only_history'); END;
