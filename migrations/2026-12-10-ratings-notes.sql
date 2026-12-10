-- Guest ratings after delivery, notes about the guest, Do not disturb (10 December 2026)
ALTER TABLE orders ADD COLUMN rating INTEGER;
ALTER TABLE orders ADD COLUMN rating_note TEXT;
ALTER TABLE orders ADD COLUMN rated_at TEXT;
ALTER TABLE stays ADD COLUMN allergies TEXT;
ALTER TABLE stays ADD COLUMN notes TEXT;
ALTER TABLE stays ADD COLUMN visit INTEGER;
ALTER TABLE stays ADD COLUMN dnd_at TEXT;
