-- Online booking of Audrey's Spa for website guests (/spa/). Run once, BEFORE the new service is deployed.
-- Only adds: the service from before this date keeps working with these columns in place.
ALTER TABLE spa_busy ADD COLUMN booking_id INTEGER;    -- a website guest's booking (bookings.id); NULL = an in-house order or time the spa blocked
ALTER TABLE bookings ADD COLUMN extra TEXT;            -- spa: JSON { title, min, end, items [[name, price]], price, total }
CREATE INDEX IF NOT EXISTS spa_booking ON spa_busy (booking_id);
-- PROVISIONAL, to confirm with the hotel (changed on the desk: Spa -> Online booking rules):
-- how many hours ahead a website guest can book, and until how many hours before they can change or cancel.
INSERT OR IGNORE INTO settings (key, value) VALUES ('spa_lead_hours', '2'), ('spa_cancel_hours', '2');
