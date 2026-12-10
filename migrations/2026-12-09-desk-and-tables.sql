-- Online Desk (requests from the website forms) and tables at Gatsby's. Run once on a database made before 9 December 2026.
ALTER TABLE bookings ADD COLUMN venue TEXT;
ALTER TABLE bookings ADD COLUMN area TEXT;
ALTER TABLE bookings ADD COLUMN table_no TEXT;
ALTER TABLE bookings ADD COLUMN occasion TEXT;
