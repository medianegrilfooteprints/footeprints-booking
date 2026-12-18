-- FootePrints booking: Day Pass, tables at Gatsby's, requests from the website. Cloudflare D1 (SQLite).
-- Run once on a new database; safe to run again (IF NOT EXISTS / INSERT OR IGNORE).

CREATE TABLE IF NOT EXISTS bookings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT NOT NULL UNIQUE,          -- DP-7K3MX, shown to guest and desk
  token         TEXT NOT NULL,                 -- secret for the guest's manage link
  idem          TEXT UNIQUE,                   -- idempotency key from the booking page (double taps)
  product       TEXT NOT NULL DEFAULT 'daypass',
  date          TEXT NOT NULL,                 -- YYYY-MM-DD, Jamaica
  slot          TEXT,                          -- HH:MM for tables; NULL for Day Pass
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
  purged_at     TEXT,                          -- personal details removed (retention)
  venue         TEXT,                          -- tables: Gatsby's Restaurant, or where dinner is that evening
  area          TEXT,                          -- tables: inside | outside | NULL (no preference)
  table_no      TEXT,                          -- tables: table chosen on the plan or given by the desk
  occasion      TEXT,                          -- tables: birthday, anniversary…
  extra         TEXT                           -- spa (product 'spa', a website guest): JSON { title, min, end, items, price, total }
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
  ('daypass_sameday_until', '15:00');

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


-- ---------- Gatsby's tables ----------
-- A weekday (dow0 Sunday … dow6 Saturday) or one date (YYYY-MM-DD) when dinner is different. A date wins over a weekday.
CREATE TABLE IF NOT EXISTS evenings (
  key        TEXT PRIMARY KEY,
  venue      TEXT NOT NULL,
  title      TEXT NOT NULL,
  note       TEXT,
  first      TEXT,                             -- first and last booking time, HH:MM; NULL = as usual
  last       TEXT,
  cap        INTEGER,                          -- online guests that evening; NULL = as usual
  extra      TEXT,                             -- JSON: theme, price, menu, places, caps
  updated_at TEXT
);
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('table_limit', '20'),          -- online guests per evening (as in Eat App); real capacity to confirm with the hotel
  ('table_slot_limit', '20'),     -- online guests arriving at the same time
  ('table_max', '5'),             -- guests per online booking; more = group request
  ('table_first', '18:00'),
  ('table_last', '21:00'),
  ('table_step', '30'),
  ('table_lead_min', '60'),       -- the latest a guest can book: 60 min before
  ('table_cancel_min', '120'),    -- guest can change or cancel until 2 hours before
  ('table_stay_min', '120'),      -- a table is kept for 2 hours (only matters with the table plan)
  ('table_plan', '[]'),           -- [{id, seats, area, shape, x, y}], drawn on the desk screen
  ('table_plan_live', '0');       -- 1 = guests choose their table on the plan
INSERT OR IGNORE INTO settings (key, value) VALUES ('hook_secret', lower(hex(randomblob(20))));
-- Saturday (Karina, 9 December 2026): dinner is at Blushy's with the bonfire, at the usual times. Seats to confirm with the hotel.
INSERT OR IGNORE INTO evenings (key, venue, title, note, updated_at) VALUES
  ('dow6', 'Blushy’s Bar & Grill', 'Saturday dinner by the bonfire', 'On Saturdays, dinner is at Blushy’s Bar & Grill by the beach. The bonfire starts at 7 PM.', '2026-12-09');
-- Special dinners (the hotel's sales calendar). extra = JSON: theme, price, menu, places, caps (see evening() in the service).
-- December 2026: hours, places, kitchen limits and the Christmas menu from the F&B Manager, 6 December. Open for booking.
-- The others show on the calendar and wait for their menus: online booking is closed until then.
INSERT OR IGNORE INTO evenings (key, venue, title, note, first, last, extra, updated_at) VALUES
  ('2026-12-24', 'Gatsby’s Restaurant', 'Christmas Eve dinner', 'Spend Christmas Eve with us in Negril. Dinner is served from 6 PM to midnight, with the last seating at 11 PM.', '18:00', '23:00', '{"theme": "christmas", "price": 69, "menu": {"title": "The Christmas menu", "sections": [{"t": "Soup", "items": [["Creamy Pumpkin and Potato Soup", "Jamaican pumpkin and potato with garlic and island herbs, finished with a swirl of cream"]]}, {"t": "Salad", "items": [["Garden Fresh Salad with House Dressing", "Crisp lettuce, ripe tomato, cucumber, carrot and sweet pepper"]]}, {"t": "Main course", "h": "Choose one, with any two sides", "items": [["Herb-Roasted Turkey with Cranberry Sauce", "Slow-roasted with fresh thyme, garlic and herbs"], ["Honey-Pineapple Glazed Ham", "Baked with golden honey and fresh pineapple until caramelised"]], "sides": "Jamaican rice and peas, creamy mashed potatoes, baked macaroni and cheese, steamed seasonal vegetables"}, {"t": "Dessert", "h": "Choose one", "items": [["Traditional Pumpkin Pie", "Cinnamon, nutmeg and vanilla in a flaky crust, with whipped cream"], ["Jamaican Fruit Cake", "Dark and rich, with fruits soaked and aged in rum, cinnamon and nutmeg"]]}]}, "places": ["Gatsby’s Restaurant", "Blushy’s Bar & Grill"], "caps": {"first": 25, "hour": 15}}', '2026-12-09'),
  ('2026-12-25', 'Gatsby’s Restaurant', 'Christmas Day dinner', 'Christmas dinner in Negril, from 6 PM to 10 PM, with the last seating at 9 PM.', '18:00', '21:00', '{"theme": "christmas", "price": 69, "menu": {"title": "The Christmas menu", "sections": [{"t": "Soup", "items": [["Creamy Pumpkin and Potato Soup", "Jamaican pumpkin and potato with garlic and island herbs, finished with a swirl of cream"]]}, {"t": "Salad", "items": [["Garden Fresh Salad with House Dressing", "Crisp lettuce, ripe tomato, cucumber, carrot and sweet pepper"]]}, {"t": "Main course", "h": "Choose one, with any two sides", "items": [["Herb-Roasted Turkey with Cranberry Sauce", "Slow-roasted with fresh thyme, garlic and herbs"], ["Honey-Pineapple Glazed Ham", "Baked with golden honey and fresh pineapple until caramelised"]], "sides": "Jamaican rice and peas, creamy mashed potatoes, baked macaroni and cheese, steamed seasonal vegetables"}, {"t": "Dessert", "h": "Choose one", "items": [["Traditional Pumpkin Pie", "Cinnamon, nutmeg and vanilla in a flaky crust, with whipped cream"], ["Jamaican Fruit Cake", "Dark and rich, with fruits soaked and aged in rum, cinnamon and nutmeg"]]}]}, "places": ["Gatsby’s Restaurant", "Blushy’s Bar & Grill"], "caps": {"first": 25, "hour": 15}}', '2026-12-09'),
  ('2026-12-31', 'Gatsby’s Restaurant', 'New Year’s Eve dinner', 'Say goodbye to the year with us. The evening runs from 6 PM to 1:30 AM. The New Year’s Eve menu and its price are coming soon, and our dinner menu is served too.', '18:00', '23:30', '{"theme": "newyear", "places": ["Gatsby’s Restaurant", "Blushy’s Bar & Grill"], "caps": {"first": 25, "hour": 15}}', '2026-12-09'),
  ('2027-02-14', 'Gatsby’s Restaurant', 'Valentine’s dinner', 'A special evening for two. The menu and the price are coming soon.', NULL, NULL, '{"theme": "valentine"}', '2026-12-09'),
  ('2027-05-09', 'Gatsby’s Restaurant', 'Mother’s Day', 'A special day for mothers. The menu and the price are coming soon.', NULL, NULL, '{"theme": "mother"}', '2026-12-09'),
  ('2027-06-20', 'Gatsby’s Restaurant', 'Father’s Day', 'A special day for fathers. The menu and the price are coming soon.', NULL, NULL, '{"theme": "father"}', '2026-12-09'),
  ('2027-08-06', 'Gatsby’s Restaurant', 'Independence Day', 'Happy Independence Day, Jamaica! Dinner is served as usual.', NULL, NULL, '{"theme": "jamaica"}', '2026-12-09'),
  ('2027-11-25', 'Gatsby’s Restaurant', 'Thanksgiving dinner', 'The menu and the price are coming soon.', NULL, NULL, '{"theme": "thanksgiving"}', '2026-12-09'),
  ('2027-12-24', 'Gatsby’s Restaurant', 'Christmas Eve dinner', 'The menu and the price are coming soon.', NULL, NULL, '{"theme": "christmas"}', '2026-12-09'),
  ('2027-12-25', 'Gatsby’s Restaurant', 'Christmas Day dinner', 'The menu and the price are coming soon.', NULL, NULL, '{"theme": "christmas"}', '2026-12-09'),
  ('2027-12-31', 'Gatsby’s Restaurant', 'New Year’s Eve dinner', 'The menu and the price are coming soon.', NULL, NULL, '{"theme": "newyear"}', '2026-12-09');
INSERT OR IGNORE INTO closures (product, date, reason, added_at) SELECT 'table', key, 'Special dinner: ' || title, '2026-12-09' FROM evenings WHERE key IN ('2027-02-14', '2027-05-09', '2027-06-20', '2027-11-25', '2027-12-24', '2027-12-25', '2027-12-31');

-- ---------- requests from the website forms ----------
CREATE TABLE IF NOT EXISTS requests (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  ext            TEXT UNIQUE,                  -- Formspark submission id (a retry never makes a second request)
  kind           TEXT NOT NULL,                -- unfinished | rooms | celebrations | retreats | spa | group | waitlist
  name           TEXT NOT NULL,
  email          TEXT,
  phone          TEXT,
  about          TEXT,                         -- room, treatment, celebration…
  when_text      TEXT,
  guests         TEXT,
  data           TEXT,                         -- every field of the form, JSON
  status         TEXT NOT NULL DEFAULT 'new',  -- new | replied | held | confirmed | declined | quiet | closed
  note           TEXT,                         -- the team's note
  channel        TEXT NOT NULL DEFAULT 'website',  -- website | desk | import
  is_test        INTEGER NOT NULL DEFAULT 0,
  received_at    TEXT NOT NULL,
  first_reply_at TEXT,
  updated_at     TEXT,
  updated_by     TEXT,
  purged_at      TEXT
);
CREATE INDEX IF NOT EXISTS requests_kind ON requests (kind, status, received_at);
CREATE TABLE IF NOT EXISTS request_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  request INTEGER NOT NULL,
  at      TEXT NOT NULL,
  who     TEXT,
  action  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS request_log_r ON request_log (request);

-- ---------- the hotel's own events, for the year calendar of the events team ----------
CREATE TABLE IF NOT EXISTS events (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  date     TEXT NOT NULL,                      -- first and last day, YYYY-MM-DD
  end_date TEXT NOT NULL,
  title    TEXT NOT NULL,
  note     TEXT,
  blocks   INTEGER NOT NULL DEFAULT 1,         -- 1 = no wedding or group event on these days
  added_at TEXT,
  added_by TEXT,
  person   INTEGER                             -- who added it; the events team can remove only its own
);
INSERT INTO events (date, end_date, title, note, blocks, added_at, added_by)
  SELECT '2027-05-28', '2027-05-31', 'Soundscape', 'Beach club weekend, a partnership event.', 1, '2026-12-10', 'setup' WHERE NOT EXISTS (SELECT 1 FROM events WHERE title = 'Soundscape');

-- Soundscape, 28–31 May 2027: no Day Pass and no table bookings (Karina, 10 December 2026).
INSERT OR IGNORE INTO closures (product, date, reason, added_at) VALUES
  ('daypass', '2027-05-28', 'Soundscape', '2026-12-10'),
  ('daypass', '2027-05-29', 'Soundscape', '2026-12-10'),
  ('daypass', '2027-05-30', 'Soundscape', '2026-12-10'),
  ('daypass', '2027-05-31', 'Soundscape', '2026-12-10'),
  ('table', '2027-05-28', 'Soundscape', '2026-12-10'),
  ('table', '2027-05-29', 'Soundscape', '2026-12-10'),
  ('table', '2027-05-30', 'Soundscape', '2026-12-10'),
  ('table', '2027-05-31', 'Soundscape', '2026-12-10');

-- ---------- the team: each person has their own sign-in to the Online Desk ----------
CREATE TABLE IF NOT EXISTS people (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL UNIQUE,             -- used to sign in, lowercase
  role       TEXT NOT NULL,                    -- admin | fb | spa | events | reservations | frontdesk | owner (ROLES in the service)
  active     INTEGER NOT NULL DEFAULT 1,
  salt       TEXT,
  hash       TEXT,                             -- NULL until the person has chosen a password
  invite     TEXT,                             -- hash of the personal link; works once, for 7 days
  invite_exp INTEGER,
  last_seen  TEXT,
  added_at   TEXT,
  added_by   TEXT
);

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
  secret     TEXT,                             -- the code and the link, sealed (AES-GCM), so the desk can show them again
  allergies  TEXT,                             -- the guest's allergies: the kitchen and the spa see them
  notes      TEXT,                             -- what they like, anything the team should know
  visit      INTEGER,                          -- which stay this is for them, when we know
  dnd_at     TEXT,                             -- Do not disturb, since (the guest turns it on and off)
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
  due        TEXT,                             -- 'YYYY-MM-DD HH:MM' Jamaica: pre-order or spa time; NULL = as soon as possible
  status     TEXT NOT NULL DEFAULT 'new',      -- new | doing | onway | done | cancelled
  created_at TEXT NOT NULL, updated_at TEXT, updated_by TEXT,
  dept       TEXT,                             -- frontdesk | gatsbys | blushys | spa
  answer_by  TEXT,                             -- 15 minutes from when that team is working
  answered_at TEXT, answered_by TEXT,          -- the first status after New, and who
  posted_at  TEXT, posted_by TEXT,             -- entered on the room bill in Room Key
  rating     INTEGER, rating_note TEXT, rated_at TEXT   -- the guest's 1–5 after delivery
);
CREATE INDEX IF NOT EXISTS orders_open ON orders (status, created_at);
CREATE TABLE IF NOT EXISTS spa_busy (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  date       TEXT NOT NULL,
  start      TEXT NOT NULL,                    -- HH:MM
  end        TEXT NOT NULL,
  note       TEXT,
  order_id   INTEGER,                          -- an in-house guest's booking (orders.id)
  created_by TEXT, created_at TEXT,
  booking_id INTEGER                           -- a website guest's booking (bookings.id); both NULL = time the spa blocked itself
);
CREATE INDEX IF NOT EXISTS spa_day ON spa_busy (date, start);
INSERT OR IGNORE INTO settings (key, value) VALUES ('room_service_fee', '20'), ('spa_rooms', '1');
CREATE INDEX IF NOT EXISTS spa_booking ON spa_busy (booking_id);
-- Website guests at the spa (/spa/). PROVISIONAL, to confirm with the hotel: hours ahead to book, hours before to change or cancel.
INSERT OR IGNORE INTO settings (key, value) VALUES ('spa_lead_hours', '2'), ('spa_cancel_hours', '2');
