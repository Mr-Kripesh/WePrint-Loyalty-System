CREATE TABLE nfc_devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, public_key TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 0, last_seen TEXT, reader_status TEXT NOT NULL DEFAULT 'Starting', created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE nfc_jobs (id TEXT PRIMARY KEY, device TEXT NOT NULL REFERENCES nfc_devices(id), member TEXT NOT NULL REFERENCES members(id), status TEXT NOT NULL DEFAULT 'pending', expires TEXT NOT NULL, result TEXT, created TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX nfc_one_pending ON nfc_jobs(device) WHERE status='pending';
--> statement-breakpoint
CREATE TABLE nfc_events (id TEXT PRIMARY KEY, device TEXT NOT NULL, hash TEXT NOT NULL, result TEXT NOT NULL, time TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX nfc_events_time ON nfc_events(time);
--> statement-breakpoint
CREATE TRIGGER nfc_event_guard BEFORE INSERT ON nfc_events BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM nfc_devices WHERE id=NEW.device AND active=1) THEN RAISE(ABORT,'inactive_device') END;
 SELECT CASE WHEN json_extract(NEW.result,'$.status')='enrolled' AND (NOT EXISTS(SELECT 1 FROM nfc_jobs WHERE id=json_extract(NEW.result,'$.job') AND device=NEW.device AND status='complete') OR NOT EXISTS(SELECT 1 FROM members WHERE id=json_extract(NEW.result,'$.member') AND card=json_extract(NEW.result,'$.card') AND status='Active')) THEN RAISE(ABORT,'enrollment_changed') END;
END;
--> statement-breakpoint
CREATE TRIGGER nfc_card_active BEFORE UPDATE OF card ON members WHEN NEW.card IS NOT NULL AND NEW.card<>COALESCE(OLD.card,'') BEGIN
 SELECT CASE WHEN NEW.status<>'Active' THEN RAISE(ABORT,'inactive_account') END;
END;
--> statement-breakpoint
DROP TRIGGER ledger_guard;
--> statement-breakpoint
CREATE TRIGGER ledger_guard BEFORE INSERT ON ledger BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM members WHERE id=NEW.member AND space=NEW.space AND status='Active') THEN RAISE(ABORT,'inactive_account') END;
 SELECT CASE WHEN (SELECT points FROM members WHERE id=NEW.member)+NEW.points<0 THEN RAISE(ABORT,'insufficient_balance') END;
 SELECT CASE WHEN NEW.policy_version<>COALESCE((SELECT version FROM policies WHERE space=NEW.space),1) THEN RAISE(ABORT,'policy_changed') END;
 SELECT CASE WHEN NEW.type='Visit reward' AND (NEW.space<>'live' OR NEW.day IS NULL OR NEW.points<>CASE (SELECT tier FROM members WHERE id=NEW.member) WHEN 'VIP' THEN 20 ELSE 10 END OR (SELECT card FROM members WHERE id=NEW.member) IS NULL OR NOT EXISTS(SELECT 1 FROM nfc_events WHERE id=NEW.request_key AND json_extract(result,'$.status')='reward' AND json_extract(result,'$.member')=NEW.member)) THEN RAISE(ABORT,'invalid_visit') END;
 SELECT CASE WHEN NEW.type='Visit reward' AND NOT EXISTS(SELECT 1 FROM nfc_events e JOIN nfc_devices d ON d.id=e.device JOIN members m ON m.id=NEW.member WHERE e.id=NEW.request_key AND d.active=1 AND d.enabled=1 AND m.card=json_extract(e.result,'$.card')) THEN RAISE(ABORT,'card_or_device_changed') END;
 SELECT CASE WHEN NEW.type='Cash payout' AND (NEW.points>-100 OR NEW.points%10<>0) THEN RAISE(ABORT,'invalid_payout') END;
END;
