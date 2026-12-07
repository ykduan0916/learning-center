-- D88 / M4-04: Per-user open-world knowledge map exploration state.
-- Strictly additive migration: zero changes to existing 51 tables.
-- Stores unlocked province towers, chosen/recommended spawn province,
-- expedition target flag, last-seen completed courses (for return-to-map restoration replay),
-- and map visual theme preference.

CREATE TABLE IF NOT EXISTS user_map_exploration (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  spawn_domain_id text,
  unlocked_domain_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  expedition_target_course_id text,
  seen_completed_course_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  map_theme text NOT NULL DEFAULT 'day' CHECK (map_theme IN ('day', 'night')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
