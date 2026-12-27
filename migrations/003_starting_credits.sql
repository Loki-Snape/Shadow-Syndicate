-- Update default starting credits for new users

ALTER TABLE users ALTER COLUMN credits SET DEFAULT 1500;
