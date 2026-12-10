-- The guest's page during the stay. Safe to run again.
-- ---------- the guest's page during the stay (/stay/) ----------
CREATE TABLE IF NOT EXISTS stays (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  room       TEXT NOT NULL,
  name       TEXT NOT NULL,
  email      TEXT,
  phone      TEXT,
  guests     INTEGER,
  arrive     TEXT NOT NULL,                    -- YYYY-MM-DD
  depart     TEXT NOT NULL,                    -- the page closes at 1 PM that day
  code       TEXT NOT NULL,                    -- hash of the 6-letter room code
  token      TEXT NOT NULL,                    -- hash of the personal link
  status     TEXT NOT NULL DEFAULT 'in',       -- in | out
  created_at TEXT, created_by TEXT, closed_at TEXT
);
CREATE INDEX IF NOT EXISTS stays_room ON stays (room, status);
CREATE TABLE IF NOT EXISTS orders (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  stay       INTEGER NOT NULL,
  kind       TEXT NOT NULL,                    -- food | spa | request
  title      TEXT NOT NULL,
  items      TEXT,                             -- [[name, qty, price]]
  note       TEXT,
  total      REAL,                             -- with tax, service charge and the room service charge
  when_text  TEXT,
  status     TEXT NOT NULL DEFAULT 'new',      -- new | doing | onway | done | cancelled
  created_at TEXT NOT NULL, updated_at TEXT, updated_by TEXT
);
CREATE INDEX IF NOT EXISTS orders_open ON orders (status, created_at);
CREATE TABLE IF NOT EXISTS spa_busy (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  date       TEXT NOT NULL,
  start      TEXT NOT NULL,                    -- HH:MM
  end        TEXT NOT NULL,
  note       TEXT,
  order_id   INTEGER,                          -- a guest's booking; NULL = time the spa blocked itself
  created_by TEXT, created_at TEXT
);
CREATE INDEX IF NOT EXISTS spa_day ON spa_busy (date, start);
INSERT OR IGNORE INTO settings (key, value) VALUES ('room_service_fee', '20'), ('spa_rooms', '1');
