-- D89 / M4-04b: Support real-time local-clock Day/Night auto theme on Star Map.
-- Strictly additive & idempotent: widens user_map_exploration.map_theme check constraint
-- to allow ('auto', 'day', 'night') and sets DEFAULT 'auto' for new rows.

DO $$
DECLARE
  c_name text;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'user_map_exploration'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%map_theme%'
  LOOP
    EXECUTE format('ALTER TABLE user_map_exploration DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE user_map_exploration
  ADD CONSTRAINT user_map_exploration_map_theme_check
  CHECK (map_theme IN ('auto', 'day', 'night'));

ALTER TABLE user_map_exploration
  ALTER COLUMN map_theme SET DEFAULT 'auto';
