-- Pre-orders: when the food is wanted. Run once.
ALTER TABLE orders ADD COLUMN due TEXT;                -- 'YYYY-MM-DD HH:MM' Jamaica: a pre-order's time or a spa booking; NULL = as soon as possible
