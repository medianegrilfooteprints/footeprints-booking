-- Personal sign-ins. Run once. The people themselves are added on the desk (Team), never in this file.
-- ---------- the team: each person has their own sign-in to the Online Desk ----------
CREATE TABLE IF NOT EXISTS people (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL UNIQUE,             -- used to sign in, lowercase
  role       TEXT NOT NULL,                    -- admin | fb | events | reservations | frontdesk (ROLES in the service)
  active     INTEGER NOT NULL DEFAULT 1,
  salt       TEXT,
  hash       TEXT,                             -- NULL until the person has chosen a password
  invite     TEXT,                             -- hash of the personal link; works once, for 7 days
  invite_exp INTEGER,
  last_seen  TEXT,
  added_at   TEXT,
  added_by   TEXT
);
ALTER TABLE events ADD COLUMN person INTEGER;             -- who added it; the events team can remove only its own
