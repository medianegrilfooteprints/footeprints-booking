-- FootePrints booking (Day Pass first, Gatsby's later). Cloudflare D1 (SQLite).
-- Run once on a new database; safe to run again (IF NOT EXISTS / INSERT OR IGNORE).

CREATE TABLE IF NOT EXISTS bookings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT NOT NULL UNIQUE,          -- DP-7K3MX, shown to guest and desk
  token         TEXT NOT NULL,                 -- secret for the guest's manage link
  idem          TEXT UNIQUE,                   -- idempotency key from the booking page (double taps)
  product       TEXT NOT NULL DEFAULT 'daypass',
  date          TEXT NOT NULL,                 -- YYYY-MM-DD, Jamaica
  slot          TEXT,                          -- HH:MM for tables later; NULL for Day Pass
  adults        INTEGER NOT NULL DEFAULT 0,
  children      INTEGER NOT NULL DEFAULT 0,    -- 4–12
  infants       INTEGER NOT NULL DEFAULT 0,    -- 0–3, free, still counted in the daily limit
  guests        INTEGER NOT NULL,              -- adults + children + infants
  name          TEXT NOT NULL,
  email         TEXT,
  phone         TEXT,
  heard         TEXT,                          -- How did you hear about us?
  notes         TEXT,
  status        TEXT NOT NULL DEFAULT 'confirmed',  -- confirmed | arrived | noshow | cancelled
  channel       TEXT NOT NULL DEFAULT 'online',     -- online | desk
  source        TEXT,                          -- utm_source/medium/campaign/content, JSON
  is_test       INTEGER NOT NULL DEFAULT 0,    -- name contains TEST
  created_at    TEXT NOT NULL,                 -- ISO UTC
  updated_at    TEXT,
  cancelled_at  TEXT,
  cancelled_by  TEXT,                          -- guest | desk
  reminder_at   TEXT,                          -- when the reminder went out
  purged_at     TEXT                           -- personal details removed (retention)
);
CREATE INDEX IF NOT EXISTS bookings_day ON bookings (product, date, status);
CREATE INDEX IF NOT EXISTS bookings_email ON bookings (email);

CREATE TABLE IF NOT EXISTS closures (
  product  TEXT NOT NULL DEFAULT 'daypass',
  date     TEXT NOT NULL,
  reason   TEXT,
  added_at TEXT,
  PRIMARY KEY (product, date)
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL,
  booking INTEGER,
  action  TEXT NOT NULL,
  who     TEXT,
  detail  TEXT
);

CREATE TABLE IF NOT EXISTS login_fail (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('daypass_limit', '20'),          -- people per day
  ('daypass_max', '10'),            -- people per booking
  ('daypass_price_adult', '30'),
  ('daypass_price_child', '20'),
  ('daypass_cancel_min', '60'),     -- guest can cancel or move until 60 min before 9 AM
  ('daypass_sameday_until', '15:00'),
  ('daypass_horizon_days', '120');

-- Jamaican public holidays 2027 (Day Pass closed). To confirm with the GM; editable on the desk screen.
-- 24 Dec – 1 Jan is closed every year by a rule in the code.
INSERT OR IGNORE INTO closures (product, date, reason, added_at) VALUES
  ('daypass', '2027-02-10', 'Ash Wednesday', '2026-12-09'),
  ('daypass', '2027-03-26', 'Good Friday', '2026-12-09'),
  ('daypass', '2027-03-29', 'Easter Monday', '2026-12-09'),
  ('daypass', '2027-05-24', 'Labour Day (observed)', '2026-12-09'),
  ('daypass', '2027-08-02', 'Emancipation Day (observed)', '2026-12-09'),
  ('daypass', '2027-08-06', 'Independence Day', '2026-12-09'),
  ('daypass', '2027-10-18', 'National Heroes Day', '2026-12-09'),
  ('daypass', '2027-12-27', 'Boxing Day (observed)', '2026-12-09');
