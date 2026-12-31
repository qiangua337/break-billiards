CREATE TABLE IF NOT EXISTS break_pair17 (
  code TEXT PRIMARY KEY NOT NULL,
  room_id TEXT NOT NULL,
  host TEXT NOT NULL,
  guest TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  changed INTEGER NOT NULL,
  state TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS break_pair17_host ON break_pair17(host,changed);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS break_pair17_expire ON break_pair17(changed);
