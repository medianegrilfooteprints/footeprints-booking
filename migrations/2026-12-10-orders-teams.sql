-- Orders go to a team and are answered within 15 minutes; the room bill is ticked off. Run once.
ALTER TABLE orders ADD COLUMN dept TEXT;          -- frontdesk | gatsbys | blushys | spa
ALTER TABLE orders ADD COLUMN answer_by TEXT;     -- 15 minutes from when that team is working
ALTER TABLE orders ADD COLUMN answered_at TEXT;   -- first status after New
ALTER TABLE orders ADD COLUMN answered_by TEXT;
ALTER TABLE orders ADD COLUMN posted_at TEXT;     -- entered on the room bill in Room Key
ALTER TABLE orders ADD COLUMN posted_by TEXT;
UPDATE orders SET dept = CASE WHEN kind = 'spa' THEN 'spa' WHEN kind = 'request' THEN 'frontdesk' WHEN title LIKE 'Dinner%' THEN 'gatsbys' ELSE 'blushys' END WHERE dept IS NULL;
UPDATE orders SET answer_by = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+15 minutes') WHERE answer_by IS NULL;
