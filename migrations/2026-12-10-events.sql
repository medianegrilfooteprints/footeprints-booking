-- The year calendar on the Celebrations page. Safe to run again.
-- ---------- the hotel's own events, for the year calendar of the events team ----------
CREATE TABLE IF NOT EXISTS events (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  date     TEXT NOT NULL,                      -- first and last day, YYYY-MM-DD
  end_date TEXT NOT NULL,
  title    TEXT NOT NULL,
  note     TEXT,
  blocks   INTEGER NOT NULL DEFAULT 1,         -- 1 = no wedding or group event on these days
  added_at TEXT,
  added_by TEXT
);
INSERT INTO events (date, end_date, title, note, blocks, added_at, added_by)
  SELECT '2027-05-28', '2027-05-31', 'Soundscape', 'Beach club weekend, a partnership event.', 1, '2026-12-10', 'setup' WHERE NOT EXISTS (SELECT 1 FROM events WHERE title = 'Soundscape');
